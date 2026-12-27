/** Real Cordis host: upstream plugins own all pressure, retention and retry policy. */
import {
  CONTEXT_WINDOW_EXCEEDED_CODE,
  type Context,
  type BasicCompactionEngine,
  type ToolResultPruner,
  type TokenMeter,
  type SessionStore,
  type LlmError,
  type Session,
  type Policy,
} from '../../vendor/dsh-runtime.mjs'
import * as legacy from '../../vendor/dsh-runtime.mjs'
import * as current from '../../vendor/alpha4/dsh-runtime.mjs'
import * as rc040 from '../../vendor/v0.4.0-rc.1/dsh-runtime.mjs'
import * as alpha1 from '../../vendor/v0.4.0-alpha.1/dsh-runtime.mjs'
import * as rc1 from '../../vendor/rc1/dsh-runtime.mjs'

import { resolveEngine, type EngineSelection, type EngineVersion } from './engines.ts'
import { createLlm, type PiHost } from './llm.ts'
import type { SummaryPrompt } from '../config.ts'
import { ImageBridge } from './images.ts'
import { homedir } from 'node:os'
import path from 'node:path'

const runtimes = {
  '0.4.0-rc.1': rc040,
  '0.4.0-alpha.1': alpha1,
  '0.3.0-rc.1': rc1,
  '0.2.3-alpha.4': current,
  '0.2.3-alpha.2': legacy,
} satisfies Record<EngineVersion, unknown>

// A pin change must not destroy policy settings for another engine. Only
// suppress known inactive keys. The selected plugin validates everything else.
const alphaKeys = new Set(['retainTail', 'quoteTokens', 'quoteRatio', 'quoteBeforeSummary',
  'includeFailedToolCalls', 'minSummaryTokens', 'maxSummaryOmissions',
  'maxPressureFailures', 'summaryToolResultLimits'])
const retiredKeys = new Set(['compactionRetries'])

type Runtime = typeof runtimes[EngineVersion]
function usesRequestFinish(runtime: Runtime) {
  return runtime === alpha1 || runtime === rc040
}

function enginePolicy(runtime: Runtime, policy: Policy): Policy {
  const modern = usesRequestFinish(runtime)
  const inactive = modern ? retiredKeys : alphaKeys
  function active(value: Policy): Policy {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value
    if (modern && value.compactionRetries !== undefined &&
        (!Number.isInteger(value.compactionRetries) || value.compactionRetries < 0))
      throw new Error('compactionRetries must be a non-negative integer')
    return Object.fromEntries(Object.entries(value).filter(([key]) => !inactive.has(key)))
  }
  const config = active(policy)
  return Array.isArray(config.modelPolicies)
    ? { ...config, modelPolicies: config.modelPolicies.map(active) }
    : config
}

// RC1 validates the summary floor at the pressure trigger. For small Pi
// windows, fit only implicit defaults and scope them to this exact route.
// Explicit budgets, including invalid ones, remain under upstream control.
function routedPolicy(runtime: Runtime, policy: Policy, host: PiHost) {
  const config = enginePolicy(runtime, policy)
  const model = host.model()
  if (runtime !== rc040 || !model?.contextWindow) return config
  const target = { provider: model.provider, model: model.id }
  const overrides = config.modelPolicies ?? []
  const match = overrides.find(p => p.provider === target.provider && p.model === target.model)
  const resolved = rc040.resolveTargetPolicy(rc040.resolveConfig(config), target)
  const window = model.contextWindow
  const fit: Policy = {}
  if (resolved.headroomTokens >= window &&
      (match?.headroomTokens ?? config.headroomTokens) === undefined) {
    // Keep the configured ratio, even when the default headroom fills the window.
    fit.headroomTokens = Math.max(1, window - Math.floor(window * resolved.thresholdRatio))
    fit.maxTokens = resolved.maxTokens
  }
  if (!resolved.summarizationProvider &&
      (match?.minSummaryTokens ?? config.minSummaryTokens) === undefined) {
    try {
      const { thresholdTokens } = rc040.resolveCompactSpec(
        { ...resolved, ...fit, minSummaryTokens: 1 }, window, completionBudget(host),
      )
      const limit = rc040.fittedOutputCap(resolved.maxTokens, window, thresholdTokens)
      if (limit < resolved.minSummaryTokens) fit.minSummaryTokens = limit
    } catch {
      // Preserve the upstream error on pressure checks. Manual compaction
      // does not need a valid pressure threshold.
    }
  }
  if (!Object.keys(fit).length) return config
  const route = { ...target, ...match, ...fit }
  return { ...config, modelPolicies: match
    ? overrides.map(p => p === match ? route : p)
    : [...overrides, route] }
}

export function validatePolicy(policy: Policy, selection?: EngineSelection) {
  const runtime = runtimes[resolveEngine(selection)]
  runtime.resolveConfig(enginePolicy(runtime, policy))
}

export interface CompatibleAgent {
  session: Session
  options: { provider: string; model: string }
  runMaintenance<T>(task: (signal: AbortSignal) => Promise<T>): Promise<T>
}
export interface EngineBundle {
  ctx: Context
  requestFailure(agent: CompatibleAgent, signal: AbortSignal, failure: { code: string; message: string }): Promise<boolean>
  images: ImageBridge
  engine: BasicCompactionEngine
  pruner: ToolResultPruner
  meter: TokenMeter
  sessions: Pick<SessionStore, 'enter' | 'announce'>
  prepareSession(id: string, cwd?: string): Session
  LlmError: typeof LlmError
  /** Installed by the pi carrier for the currently exclusive operation. */
  flush?: (session: Session) => Promise<void>
}
export async function createEngine(
  host: PiHost,
  config: Policy = {},
  summaryPrompt?: SummaryPrompt,
  selection: EngineSelection = 'latest',
): Promise<EngineBundle> {
  const runtime = runtimes[resolveEngine(selection)]
  const ctx = new runtime.Context()
  try {
    if (host.notify)
      ctx.logger.exporter({
        levels: { default: 1 },
        export: (record: { type: string; args: unknown[] }) =>
          host.notify?.(
            `dcp: ${record.args.map(String).join(' ')}`,
            record.type === 'error' ? 'error' : 'warning',
          ),
      })
    await ctx.plugin(runtime.LocalAttachmentStore, {
      dshHome:
        host.attachmentHome?.() ??
        path.join(
          process.env.PI_CODING_AGENT_DIR ?? path.join(homedir(), '.pi/agent'),
          'dcp-assets',
        ),
    })
    const images = new ImageBridge(ctx.get('attachments'), runtime.LlmError)
    // The plugins consume agent lifecycle events; pi retains ownership of the actual loop.
    ctx.provide('agents', new Map<string, CompatibleAgent>())
    await ctx.plugin({
      name: 'pi-compaction-llm',
      apply: (service: Context) =>
        service.provide('llm', createLlm(host, images, summaryPrompt, runtime.LlmError)),
    })
    if ('MemorySessionDataService' in runtime) await ctx.plugin(runtime.MemorySessionDataService)
    await ctx.plugin(runtime.SessionStore)
    await ctx.plugin(runtime.SessionProjectionRegistry)
    await ctx.plugin(runtime.ImageOffloadPlugin)
    await ctx.plugin(runtime.TokenMeter)
    await ctx.plugin(runtime.ToolResultPruner)
    await ctx.plugin(runtime.BasicCompactionEngine, routedPolicy(runtime, config, host))
    const sessions = ctx.get('sessions')
    const bundle: EngineBundle = {
      ctx,
      images,
      engine: ctx.get('compaction'),
      pruner: ctx.get('toolResultPruner'),
      meter: ctx.get('tokenMeter'),
      sessions,
      LlmError: runtime.LlmError,
      async requestFailure(agent, signal, failure) {
        signal.throwIfAborted()
        const action = usesRequestFinish(runtime)
          ? await ctx.waterfall('agent/request-finish', { agent, signal, reason: { kind: 'error', failure } },
              async () => ({ kind: 'throw' }))
          : await ctx.waterfall('agent/request-error', { agent, signal, failure },
              async () => ({ kind: 'throw' }))
        return action?.kind === 'retry'
      },
      prepareSession(id, cwd) {
        if (runtime === legacy)
          return (sessions as SessionStore).prepare(id, { meta: { cwd, isSeeded: false, delegationDepth: 0 } })
        if ('MemorySessionDataService' in runtime) {
          const header = runtime.buildSessionHeader(id, { cwd })
          const log = runtime.checkSessionLog(id, header, undefined, undefined, 'snapshot')
          const data = new runtime.ArraySessionData(log, ctx.get('sessionData'))
          return sessions.prepare(data, { mode: 'create' })
        }
        const header = current.buildSessionHeader(id, { cwd })
        const log = current.checkSessionLog(id, header, undefined, undefined, 'snapshot')
        return (sessions as current.SessionStore).prepare(new current.ArraySessionData(log), { mode: 'create' })
      },
    }
    ctx.on('session/flush', async (session: Session) => {
      if (!bundle.flush)
        throw new Error(
          'dcp: no pi persistence carrier installed for this operation',
        )
      await bundle.flush(session)
    })
    return bundle
  } catch (error) {
    await ctx.fiber.dispose()
    throw error
  }
}
export function completionBudget(host: PiHost): number {
  return Number(host.model()?.maxTokens ?? 0)
}
export function budget(host: PiHost, config: Policy = {}, selection: EngineSelection = 'latest') {
  const model = host.model()
  if (!model?.contextWindow) return undefined
  const runtime = runtimes[resolveEngine(selection)]
  const policy = runtime.resolveTargetPolicy(runtime.resolveConfig(routedPolicy(runtime, config, host)), {
    provider: model.provider,
    model: model.id,
  })
  const spec: ReturnType<typeof legacy.resolveCompactSpec> & { quoteTokens?: number; retainTail?: boolean } = runtime.resolveCompactSpec(
    policy,
    Number(model.contextWindow),
    completionBudget(host),
  )
  return {
    contextWindow: Number(model.contextWindow),
    threshold: spec.thresholdTokens,
    minSummary: runtime === rc040 ? policy.minSummaryTokens : undefined,
    headroom: policy.headroomTokens,
    retain: spec.retainTokens,
    quote: spec.retainTail ? undefined : spec.quoteTokens,
    maxOverflowRetries: spec.maxOverflowRetries,
  }
}
export function enterSession(
  bundle: EngineBundle,
  session: Session,
): () => void {
  const leave = bundle.sessions.enter(session)
  try {
    bundle.sessions.announce(session)
    return leave
  } catch (error) {
    leave()
    throw error
  }
}

/** Translate a pi operation into the upstream plugin's public event/command seam. */
export async function executeCompaction(
  bundle: EngineBundle,
  agent: CompatibleAgent,
  trigger: 'pressure' | 'manual' | 'overflow',
  signal: AbortSignal,
) {
  signal.throwIfAborted()
  const before = bundle.meter.measure(agent.session).totalTokens
  const revision = agent.session.seq
  let result,
    retry = false
  if (trigger === 'manual')
    result = await bundle.engine.compactNow(agent, signal)
  else if (trigger === 'pressure') {
    await bundle.ctx.waterfall(
      'agent/pre-step',
      { agent, signal, modelSelection: agent.options },
      async () => ({ kind: 'continue' }),
    )
  } else {
    retry = await bundle.requestFailure(agent, signal, {
      code: CONTEXT_WINDOW_EXCEEDED_CODE,
      message: 'Provider confirmed context window exceeded',
    })
  }
  return {
    result,
    retry,
    before,
    after: bundle.meter.measure(agent.session).totalTokens,
    changed: revision !== agent.session.seq,
  }
}
