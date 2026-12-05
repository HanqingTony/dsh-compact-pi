/** Project-local settings for the DSH policy. */
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { resolveConfig, type Policy } from '../vendor/dsh-runtime.mjs'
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

function validateConfig(value: unknown): Partial<DcpConfig> {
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
  const policy = (record.policy ?? {}) as Policy
  resolveConfig(policy)
  if (record.summaryPrompt !== undefined) {
    const value = record.summaryPrompt
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new Error('dcp.json: summaryPrompt must be an object')
    const prompt = value as Record<string, unknown>
    for (const key of Object.keys(prompt))
      if (!['mode', 'text'].includes(key))
        throw new Error(`dcp.json: unknown summaryPrompt setting ${key}`)
    if (prompt.mode === 'native') {
      if (prompt.text !== undefined)
        throw new Error('dcp.json: summaryPrompt.text is only used with override or append')
    } else {
      if (prompt.mode !== 'override' && prompt.mode !== 'append')
        throw new Error('dcp.json: summaryPrompt.mode must be native, override, or append')
      if (typeof prompt.text !== 'string' || !prompt.text.trim())
        throw new Error('dcp.json: summaryPrompt.text must be a non-empty string')
    }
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
  return record as Partial<DcpConfig>
}

export async function loadConfig(cwd: string, agentDir?: string): Promise<DcpConfig> {
  const config = { policy: {}, audit: true, ...validateConfig(await readConfig(cwd)) }
  if (agentDir && (!config.summaryPrompt || !config.compactionEngine)) {
    const userConfig = await readUserConfig(agentDir)
    if (!config.summaryPrompt && userConfig.summaryPrompt) config.summaryPrompt = userConfig.summaryPrompt
    if (!config.compactionEngine && userConfig.compactionEngine) config.compactionEngine = userConfig.compactionEngine
  }
  return config
}

function piAgentDir(): string {
  const agentDir = process.env.PI_CODING_AGENT_DIR || path.join(homedir(), '.pi', 'agent')
  return agentDir.replace(/^~(?=[/\\]|$)/, homedir())
}

async function readUserConfig(dir: string): Promise<Partial<DcpConfig>> {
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
export type CompactionSettings = Pick<DcpConfig, 'summaryPrompt' | 'compactionEngine'>

export function readCompactionSettings(cwd: string, scope: SettingScope): Promise<Partial<DcpConfig>> {
  return scope === 'global' ? readUserConfig(piAgentDir()) : readConfig(cwd).then(validateConfig)
}

function promptDraftFile(cwd: string, scope: SettingScope) {
  const key = scope === 'global' ? 'global' : createHash('sha256').update(path.resolve(cwd)).digest('hex')
  return path.join(piAgentDir(), 'dcp-prompt-drafts', `${key}.json`)
}

export async function readSummaryPromptDraft(cwd: string, scope: SettingScope) {
  const file = promptDraftFile(cwd, scope)
  try {
    const { summaryPrompt } = validateConfig(JSON.parse(await readFile(file, 'utf8')))
    return summaryPrompt?.mode === 'native' ? undefined : summaryPrompt
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

export async function saveCompactionSettings(cwd: string, scope: SettingScope, changes: CompactionSettings) {
  const dir = scope === 'global' ? piAgentDir() : path.join(cwd, '.pi')
  const previous = await readCompactionSettings(cwd, scope)
  const config = { ...previous, ...changes }
  if (!config.summaryPrompt) delete config.summaryPrompt
  if (!config.compactionEngine) delete config.compactionEngine
  validateConfig(config)
  const oldPrompt = previous.summaryPrompt
  const newPrompt = config.summaryPrompt
  if (oldPrompt && oldPrompt.mode !== 'native' &&
    (!newPrompt || newPrompt.mode === 'native' || newPrompt.text !== oldPrompt.text))
    await writeConfig(promptDraftFile(cwd, scope), { summaryPrompt: oldPrompt })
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
  resolveConfig(policy)
  await writeConfig(path.join(cwd, '.pi', 'dcp.json'), { ...config, policy })
}

async function writeConfig(file: string, config: Partial<DcpConfig>) {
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
