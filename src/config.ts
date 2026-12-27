/** Project-local settings for the DSH policy. */
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { validatePolicy } from './dsh/engine.ts'
import type { Policy } from '../vendor/dsh-runtime.mjs'
import { isEngineSelection, type EngineSelection } from './dsh/engines.ts'
export interface DcpConfig {
  policy: Policy
  audit: boolean
  summaryPrompt?: SummaryPrompt
  compactionEngine?: EngineSelection
  dshBackends?: Record<string, DshBackend>
}
export interface DshBackend {
  home: string
  sessionRoot?: string
}
export type CustomSummaryPrompt = { mode: 'override' | 'append'; text: string }
export type SummaryPrompt = { mode: 'native' } | CustomSummaryPrompt
type StoredSummaryPrompt = { mode?: SummaryPrompt['mode']; text?: string }
type StoredConfig = Partial<Omit<DcpConfig, 'summaryPrompt'>> & { summaryPrompt?: StoredSummaryPrompt }

type SummaryModel = { provider: string; id: string }

async function readConfig(cwd: string): Promise<unknown> {
  for (const file of ['dcp.json', 'zcp.json']) {
    try {
      return JSON.parse(await readFile(path.join(cwd, '.pi', file), 'utf8'))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
  return {}
}

function validateConfig(value: unknown): StoredConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('dcp.json must be an object')
  const record = value as Record<string, unknown>
  for (const key of Object.keys(record))
    if (!['policy', 'audit', 'summaryPrompt', 'dshBackends', 'compactionEngine'].includes(key))
      throw new Error(`dcp.json: unknown setting ${key}`)
  if (record.audit !== undefined && typeof record.audit !== 'boolean')
    throw new Error('dcp.json: audit must be boolean')
  if (record.compactionEngine !== undefined && !isEngineSelection(record.compactionEngine))
    throw new Error('dcp.json: compactionEngine must be latest or a bundled DSH version')
  if (
    record.policy !== undefined &&
    (!record.policy ||
      typeof record.policy !== 'object' ||
      Array.isArray(record.policy))
  )
    throw new Error('dcp.json: policy must be an object')
  if (record.summaryPrompt !== undefined) {
    const value = record.summaryPrompt
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new Error('dcp.json: summaryPrompt must be an object')
    const prompt = value as Record<string, unknown>
    for (const key of Object.keys(prompt))
      if (!['mode', 'text'].includes(key))
        throw new Error(`dcp.json: unknown summaryPrompt setting ${key}`)
    if (prompt.mode !== undefined && prompt.mode !== 'native' && prompt.mode !== 'override' && prompt.mode !== 'append')
      throw new Error('dcp.json: summaryPrompt.mode must be native, override, or append')
    if ((prompt.mode === 'override' || prompt.mode === 'append' || prompt.text !== undefined) &&
        (typeof prompt.text !== 'string' || !prompt.text.trim()))
      throw new Error('dcp.json: summaryPrompt.text must be a non-empty string')
  }
  if (record.dshBackends !== undefined) {
    const backends = record.dshBackends
    if (!backends || typeof backends !== 'object' || Array.isArray(backends))
      throw new Error('dcp.json: dshBackends must be an object of named local backends')
    for (const [name, backend] of Object.entries(backends)) {
      if (!name.trim() || !backend || typeof backend !== 'object' || Array.isArray(backend)
          || Object.keys(backend).some(key => key !== 'home' && key !== 'sessionRoot')
          || typeof backend.home !== 'string' || !path.isAbsolute(backend.home)
          || (backend.sessionRoot !== undefined &&
            (typeof backend.sessionRoot !== 'string' || !path.isAbsolute(backend.sessionRoot))))
        throw new Error(`dcp.json: dshBackends.${name} requires an absolute local home and optional absolute sessionRoot`)
    }
  }
  return record as StoredConfig
}

export async function loadConfig(cwd: string, agentDir?: string): Promise<DcpConfig> {
  const { summaryPrompt, ...settings } = validateConfig(await readConfig(cwd))
  const config: DcpConfig = { policy: {}, audit: true, ...settings }
  let effectivePrompt = activeSummaryPrompt(summaryPrompt)
  if (agentDir && (!effectivePrompt || !config.compactionEngine)) {
    const userConfig = await readUserConfig(agentDir)
    effectivePrompt ??= activeSummaryPrompt(userConfig.summaryPrompt)
    if (!config.compactionEngine && userConfig.compactionEngine) config.compactionEngine = userConfig.compactionEngine
  }
  validatePolicy(config.policy, config.compactionEngine)
  if (effectivePrompt) config.summaryPrompt = effectivePrompt
  return config
}

function activeSummaryPrompt(prompt?: StoredSummaryPrompt): SummaryPrompt | undefined {
  if (prompt?.mode === 'native') return { mode: 'native' }
  if (prompt?.mode && prompt.text !== undefined) return { mode: prompt.mode, text: prompt.text }
}

function piAgentDir(): string {
  const agentDir = process.env.PI_CODING_AGENT_DIR || path.join(homedir(), '.pi', 'agent')
  return agentDir.replace(/^~(?=[/\\]|$)/, homedir())
}

async function readUserConfig(dir: string): Promise<StoredConfig> {
  const file = path.join(dir, 'dcp.json')
  try {
    return validateConfig(JSON.parse(await readFile(file, 'utf8')))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}
    throw new Error(`${file}: ${(error as Error).message}`, { cause: error })
  }
}

export function loadCompactionConfig(cwd: string): Promise<DcpConfig> {
  return loadConfig(cwd, piAgentDir())
}

export type SettingScope = 'workspace' | 'global'
export type CompactionSettings = Pick<StoredConfig, 'summaryPrompt' | 'compactionEngine'>

export function readCompactionSettings(cwd: string, scope: SettingScope): Promise<StoredConfig> {
  return scope === 'global' ? readUserConfig(piAgentDir()) : readConfig(cwd).then(validateConfig)
}

function promptDraftFile(cwd: string, scope: SettingScope) {
  const key = scope === 'global' ? 'global' : createHash('sha256').update(path.resolve(cwd)).digest('hex')
  return path.join(piAgentDir(), 'dcp-prompt-drafts', `${key}.json`)
}

/** Recover text written by the earlier settings menu's draft storage. */
export async function readLegacySummaryPromptText(cwd: string, scope: SettingScope) {
  const file = promptDraftFile(cwd, scope)
  try {
    const { summaryPrompt } = validateConfig(JSON.parse(await readFile(file, 'utf8')))
    return summaryPrompt?.text
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

export async function saveCompactionSettings(cwd: string, scope: SettingScope, changes: CompactionSettings) {
  const dir = scope === 'global' ? piAgentDir() : path.join(cwd, '.pi')
  const previous = await readCompactionSettings(cwd, scope)
  const config = { ...previous, ...changes }
  if (Object.hasOwn(changes, 'summaryPrompt')) {
    const mode = changes.summaryPrompt?.mode
    const text = changes.summaryPrompt?.text ?? previous.summaryPrompt?.text ??
      await readLegacySummaryPromptText(cwd, scope)
    config.summaryPrompt = mode || text ? { mode, text } : undefined
  }
  if (!config.summaryPrompt) delete config.summaryPrompt
  if (!config.compactionEngine) delete config.compactionEngine
  validateConfig(config)
  const workspace = scope === 'workspace' ? config : validateConfig(await readConfig(cwd))
  const selection = workspace.compactionEngine ?? (scope === 'global'
    ? config.compactionEngine : (await readUserConfig(piAgentDir())).compactionEngine)
  validatePolicy(workspace.policy ?? {}, selection)
  await writeConfig(path.join(dir, 'dcp.json'), config)
}

export function summaryModelLabel(policy: Policy): string {
  return policy.summarizationProvider && policy.summarizationModel
    ? `${policy.summarizationProvider}/${policy.summarizationModel}`
    : 'Auto (last model that answered, then current request model)'
}

/** Set the project default while preserving per-model policies and other settings. */
export async function saveSummaryModel(cwd: string, model?: SummaryModel): Promise<void> {
  const config = validateConfig(await readConfig(cwd))
  const policy = { ...config.policy }
  if (model) {
    policy.summarizationProvider = model.provider
    policy.summarizationModel = model.id
  } else {
    if (policy.summarizationProvider === undefined) return
    delete policy.summarizationProvider
    delete policy.summarizationModel
  }
  validatePolicy(policy, config.compactionEngine ?? (await readUserConfig(piAgentDir())).compactionEngine)
  await writeConfig(path.join(cwd, '.pi', 'dcp.json'), { ...config, policy })
}

async function writeConfig(file: string, config: StoredConfig) {
  const dir = path.dirname(file)
  await mkdir(dir, { recursive: true })
  const temp = path.join(dir, `.dcp-${randomUUID()}.tmp`)
  try {
    await writeFile(temp, JSON.stringify(config, null, 2) + '\n', {
      flag: 'wx',
      mode: 0o600,
    })
    await rename(temp, file)
  } finally {
    await rm(temp, { force: true })
  }
}
