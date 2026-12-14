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
import * as rc1 from '../../vendor/rc1/dsh-runtime.mjs'

import { resolveEngine, type EngineSelection, type EngineVersion } from './engines.ts'
import { createLlm, type PiHost } from './llm.ts'
import type { SummaryPrompt } from '../config.ts'
import { ImageBridge } from './images.ts'
import { homedir } from 'node:os'
import path from 'node:path'

const runtimes = {
  '0.3.0-rc.1': rc1,
  '0.2.3-alpha.4': current,
  '0.2.3-alpha.2': legacy,
} satisfies Record<EngineVersion, unknown>

export interface CompatibleAgent {
  session: Session
  options: { provider: string; model: string }
  runMaintenance<T>(task: (signal: AbortSignal) => Promise<T>): Promise<T>
}
export interface EngineBundle {
  ctx: Context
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
    if (runtime === rc1) await ctx.plugin(rc1.MemorySessionDataService)
    await ctx.plugin(runtime.SessionStore)
    await ctx.plugin(runtime.SessionProjectionRegistry)
    await ctx.plugin(runtime.ImageOffloadPlugin)
    await ctx.plugin(runtime.TokenMeter)
    await ctx.plugin(runtime.ToolResultPruner)
    await ctx.plugin(runtime.BasicCompactionEngine, config)
    const sessions = ctx.get('sessions')
    const bundle: EngineBundle = {
      ctx,
      images,
      engine: ctx.get('compaction'),
      pruner: ctx.get('toolResultPruner'),
      meter: ctx.get('tokenMeter'),
      sessions,
      LlmError: runtime.LlmError,
      prepareSession(id, cwd) {
        if (runtime === legacy)
          return (sessions as SessionStore).prepare(id, { meta: { cwd, isSeeded: false, delegationDepth: 0 } })
        if (runtime === rc1) {
          const header = rc1.buildSessionHeader(id, { cwd })
          const log = rc1.checkSessionLog(id, header, undefined, undefined, 'snapshot')
          const data = new rc1.ArraySessionData(log, ctx.get('sessionData'))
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
  const spec = runtime.resolveCompactSpec(
    runtime.resolveTargetPolicy(runtime.resolveConfig(config), {
      provider: model.provider,
      model: model.id,
    }),
    Number(model.contextWindow),
    completionBudget(host),
  )
  return {
    contextWindow: Number(model.contextWindow),
    threshold: spec.thresholdTokens,
    retain: spec.retainTokens,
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
    const action = await bundle.ctx.waterfall(
      'agent/request-error',
      {
        agent,
        signal,
        failure: {
          code: CONTEXT_WINDOW_EXCEEDED_CODE,
          message: 'Provider confirmed context window exceeded',
        },
      },
      async () => ({ kind: 'throw' }),
    )
    retry = action?.kind === 'retry'
  }
  return {
    result,
    retry,
    before,
    after: bundle.meter.measure(agent.session).totalTokens,
    changed: revision !== agent.session.seq,
  }
}
