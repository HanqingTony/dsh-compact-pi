/** DSH transactions over exact pi request snapshots; pi owns every durable write. */
import { isContextOverflow } from '@earendil-works/pi-ai/utils/overflow'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { homedir } from 'node:os'
import { IMAGE_OFFLOAD_REQUIRED_CODE } from '../vendor/dsh-runtime.mjs'
import packageInfo from '../package.json' with { type: 'json' }
import { engineInfo, resolveEngine } from './dsh/engines.ts'
import type { AgentMessage } from '@earendil-works/pi-agent-core'
import { convertToLlm } from '../vendor/pi-messages.mjs'
import type {
  ExtensionAPI,
  ExtensionContext,
  SessionBeforeCompactEvent,
  CompactionResult,
  SessionBoundaryDraft,
  SessionEntry,
} from '@earendil-works/pi-coding-agent'
import { createSyncState, syncPiEntries, closeTurn } from './dsh/sync.ts'
import {
  createEngine,
  executeCompaction,
  enterSession,
  type EngineBundle,
  type CompatibleAgent,
  budget,
  completionBudget,
} from './dsh/engine.ts'
import { dshMessageToPi } from './dsh/messages.ts'
import { assertCompatible } from './dsh/capabilities.ts'
import type { PiHost } from './dsh/llm.ts'
import { summaryModelLabel, type DcpConfig } from './config.ts'
import type { DshEvent } from '../vendor/dsh-runtime.mjs'

import {
  compactionInfo,
  compactionDetails,
  type CompactionInfo,
} from './compaction-info.ts'

export const JOURNAL = 'dcp/transaction-v1'
type Slot = { keep: number } | { message: AgentMessage; origin?: number }
export interface Transaction {
  version: 1
  createdAt: number
  before: string[]
  after: Slot[]
  tokensBefore: number
  tokensAfter: number
  events?: DshEvent[]
  info?: CompactionInfo
}
function canonical(value: unknown, legacy = false, root = true): string {
  if (Array.isArray(value)) return `[${value.map(item => canonical(item, legacy, false)).join(',')}]`
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .filter(([key, value]) => (key !== 'timestamp' || (!root && !legacy)) && value !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => `${JSON.stringify(key)}:${canonical(value, legacy, false)}`)
      .join(',')}}`
  return JSON.stringify(value) ?? 'null'
}
export function fingerprint(message: AgentMessage): string {
  return 'v2:' + createHash('sha256').update(canonical(message)).digest('hex')
}
export function replay(
  messages: readonly AgentMessage[],
  records: readonly Transaction[],
): AgentMessage[] {
  return replayWithTransactions(messages, records).messages
}

function replayWithTransactions(
  messages: readonly AgentMessage[],
  records: readonly Transaction[],
) {
  let current = [...messages]
  let origins: (number | undefined)[] = messages.map((_, index) => index)
  const applied: Transaction[] = []
  for (const record of records) {
    if (record.version !== 1 || record.before.length > current.length) continue
    if (
      !record.before.every(
        (hash, index) => hash === (hash.startsWith('v2:')
          ? fingerprint(current[index]!)
          : createHash('sha256').update(canonical(current[index], true)).digest('hex')),
      )
    )
      continue
    applied.push(record)
    const prefix = record.after.map((slot) =>
      'keep' in slot ? current[slot.keep]! : slot.message,
    )
    origins = [
      ...record.after.map((slot) =>
        'keep' in slot
          ? origins[slot.keep]
          : slot.origin === undefined
            ? undefined
            : origins[slot.origin],
      ),
      ...origins.slice(record.before.length),
    ]
    current = [...prefix, ...current.slice(record.before.length)]
  }
  return { messages: current, applied, origins }
}

export function readTransactions(entries: readonly SessionEntry[]): Transaction[] {
  // Branch membership is authoritative. A checkpoint from an abandoned branch
  // must never affect requests on the branch currently selected in pi.
  return entries.flatMap((entry) => {
    if (
      entry.type !== 'custom' ||
      ![JOURNAL, 'zcp/transaction-v1'].includes(entry.customType)
    )
      return []
    const record = entry.data as Transaction | undefined
    if (record?.version !== 1) return []
    const valid = Array.isArray(record.before) && record.before.every(hash => typeof hash === 'string')
      && Array.isArray(record.after) && record.after.every(slot => {
        if (!slot || typeof slot !== 'object') return false
        const inRange = (index: number) => Number.isInteger(index) && index >= 0 && index < record.before.length
        if ('keep' in slot) return inRange(slot.keep) && !('message' in slot)
        return slot.message && typeof slot.message.role === 'string'
          && (slot.origin === undefined || inRange(slot.origin))
      })
    if (!valid) {
      console.warn('dcp: skipped malformed transaction', entry.id)
      return []
    }
    return [record]
  })
}

export class DshBridge {
  private ctx: ExtensionContext
  private readonly pi: Pick<
    ExtensionAPI,
    'appendEntry' | 'getAllTools' | 'getActiveTools'
  >
  private readonly config: DcpConfig
  private running = false
  private bundle: Promise<EngineBundle> | undefined
  private bundleRoute?: string
  private agent: CompatibleAgent | undefined
  private agentLeaf: string | null | undefined
  private lastTokens = 0
  overflowPending = false
  ready = true
  get isCompacting(): boolean {
    return this.running
  }

  constructor(
    pi: Pick<ExtensionAPI, 'appendEntry' | 'getAllTools' | 'getActiveTools'>,
    ctx: ExtensionContext,
    config: DcpConfig = { policy: {}, audit: true },
  ) {
    this.pi = pi
    this.ctx = ctx
    this.config = config
  }
  updateContext(ctx: ExtensionContext): void {
    this.ctx = ctx
  }
  private records(): Transaction[] {
    return readTransactions(this.ctx.sessionManager.getBranch())
  }
  private host(): PiHost {
    return {
      attachmentHome: () =>
        path.join(
          this.ctx.sessionManager.getSessionFile()
            ? path.dirname(this.ctx.sessionManager.getSessionFile()!)
            : (process.env.PI_CODING_AGENT_DIR ??
                path.join(homedir(), '.pi/agent')),
          '.dcp-assets',
        ),
      notify: (message, level) => this.ctx.ui.notify(message, level),
      model: () => this.ctx.model,
      findModel: (provider, model) =>
        provider && model
          ? this.ctx.modelRegistry.find(provider, model)
          : undefined,
      complete: (model, context, options) => options.reasoning
        ? this.ctx.modelRegistry.streamSimple(model, context, options).result()
        : this.ctx.modelRegistry.complete(model, context, options),
      systemPrompt: () => this.ctx.getSystemPrompt(),
    }
  }
  private snapshotMessages(): AgentMessage[] {
    return this.ctx.sessionManager
      .buildSessionProjection()
      .messages.filter((message) => message.role !== 'system')
  }

  /** Runs only over a captured request. Never opens or rewrites pi's session file. */
  private async run(
    { messages: input, applied }: ReturnType<typeof replayWithTransactions>,
    signal: AbortSignal | undefined,
    force: boolean,
    instructions?: string,
    trigger: CompactionInfo['trigger'] = force ? 'manual' : 'pressure',
  ) {
    assertCompatible(this.ctx.model, input, instructions)
    if (this.running) throw new Error('dcp: compaction already in progress')
    this.running = true
    const started = performance.now()
    const baseSession = this.ctx.sessionManager.getSessionId()
    const baseLeaf = this.ctx.sessionManager.getLeafId()
    if (
      this.agentLeaf &&
      !this.ctx.sessionManager
        .getBranch()
        .some((entry) => entry.id === this.agentLeaf)
    )
      this.agent = undefined
    this.agentLeaf = baseLeaf
    const host = this.host()
    const route = JSON.stringify([this.ctx.model?.provider, this.ctx.model?.id,
      this.ctx.model?.contextWindow, this.ctx.model?.maxTokens])
    // RC1's small-window defaults are resolved for the active Pi route.
    if (this.bundle && this.bundleRoute !== route) {
      try {
        await this.close()
      } catch (error) {
        this.running = false
        throw error
      }
    }
    this.bundleRoute = route
    const bundle = await (this.bundle ??= createEngine(
      host,
      this.config.policy,
      this.config.summaryPrompt,
      this.config.compactionEngine,
    ).catch((error) => {
      this.running = false
      this.bundle = undefined
      throw error
    }))
    let leave: (() => void) | undefined
    const operationSignal = signal ?? new AbortController().signal
    try {
      operationSignal.throwIfAborted()
      const session = bundle.prepareSession(
        this.ctx.sessionManager.getSessionId(),
        this.ctx.cwd,
      )
      leave = enterSession(bundle, session)
      const state = createSyncState()
      syncPiEntries(
        session,
        [
          {
            type: 'message',
            id: 'system',
            message: { role: 'system', content: host.systemPrompt() },
          },
        ],
        state,
      )
      const model = host.model()
      if (!model) throw new Error('dcp: select a model before compacting')
      const level = this.ctx.thinkingLevel
      const routeOptions = {
        provider: model.provider, model: model.id,
        ...(resolveEngine(this.config.compactionEngine) === '0.4.0-rc.1' &&
          level && level !== 'off' && model.reasoning ? { reasoningEffort: level } : {}),
      }
      const active = new Set(this.pi.getActiveTools())
      const tools = this.pi
        .getAllTools()
        .filter((tool) => active.has(tool.name))
        .map(({ name, description, parameters }) => ({
          name,
          description,
          parameters,
        }))
      // pi tool schemas carry TypeBox runtime metadata (including non-enumerable
      // fields). DSH accepts plain JSON only; persist the same wire representation
      // that pi serializes for providers, rather than the live schema objects.
      session.append(
        'request/header',
        JSON.parse(
          JSON.stringify({
            header: {
              config: {
                ...routeOptions,
                maxTokens: completionBudget(host),
              },
              ...(tools.length ? { tools } : {}),
            },
            reason: 'initial',
          }),
        ),
      )
      const usageAfter = Math.max(
        0,
        ...this.records().map((record) => record.createdAt ?? 0),
      )
      const entries = input.map((message, index) => {
        let mapped = convertToLlm([message])[0] ?? {
          role: 'user',
          content: [],
          timestamp: 0,
        }
        // Provider usage predating a replacement prices the old transcript.
        // The upstream meter can only reuse samples for the current envelope.
        if (
          mapped.role === 'assistant' &&
          (mapped.timestamp <= usageAfter ||
            mapped.provider !== model.provider ||
            mapped.model !== model.id)
        )
          mapped = {
            ...mapped,
            usage: {
              input: 0,
              output: 0,
              cacheRead: 0,
              cacheWrite: 0,
              totalTokens: 0,
              cost: {
                input: 0,
                output: 0,
                cacheRead: 0,
                cacheWrite: 0,
                total: 0,
              },
            },
          }
        // A leading checkpoint is protected when Alpha 1 reduces an oversized
        // summary input. Only trust Pi's role or a committed journal replacement.
        const checkpoint = index === 0 && (message.role === 'compactionSummary' ||
          (message.role === 'user' && applied.some(record => {
            const first = record.after[0]
            return record.info?.summaries && first && 'message' in first &&
              first.origin === undefined && first.message === message
          })))
        const injected = mapped.role === 'user' && message.role !== 'user'
        return { type: 'message', id: `input-${index}`, message: mapped, checkpoint, injected }
      })
      await bundle.images.prepare(
        entries.map((entry) => entry.message),
        operationSignal,
      )
      syncPiEntries(session, entries, state, {
        imageToDsh: bundle.images.toDsh,
      })
      const originalSeqs = new Set(session.surface.nodes)
      const tokensBefore = bundle.meter.measure(session).totalTokens
      let failure: unknown
      let outcome: Awaited<ReturnType<typeof executeCompaction>> | undefined
      let persisted: Transaction | undefined
      const assertBranch = () => {
        if (
          this.ctx.model?.provider !== model.provider ||
          this.ctx.model?.id !== model.id
        )
          throw new Error(
            'dcp: model changed during compaction; only a fixed route is supported',
          )
        const branch = this.ctx.sessionManager.getBranch()
        if (
          baseSession !== this.ctx.sessionManager.getSessionId() ||
          (baseLeaf && !branch.some((entry) => entry.id === baseLeaf))
        )
          throw new Error('dcp: active branch changed during compaction')
        const added = baseLeaf
          ? branch.slice(branch.findIndex((entry) => entry.id === baseLeaf) + 1)
          : branch
        if (
          added.some((entry) =>
            [
              'message',
              'custom_message',
              'context_edit',
              'compaction',
              'branch_summary',
            ].includes(entry.type),
          )
        )
          throw new Error(
            'dcp: context changed during compaction; concurrent input is outside the compatibility scope',
          )
      }
      const render = () => {
        assertBranch()
        const names = new Map<string, string>()
        for (const message of input)
          if (message.role === 'assistant')
            for (const block of message.content)
              if (block.type === 'toolCall') names.set(block.id, block.name)
        const after: Slot[] = []
        const output: AgentMessage[] = []
        const origins: (number | undefined)[] = []
        for (const seq of session.surface.nodes) {
          const event = session.eventAt(seq)!
          const message = session.deriveEventMessage(event)
          if (!message || message.role === 'system') continue
          const match = /^input-(\d+)$/.exec(message.id ?? '')
          const index = match ? Number(match[1]) : undefined
          if (
            index !== undefined &&
            originalSeqs.has(seq) &&
            !message.content.some(
              (block: any) => block.type === 'image' && block.offloaded,
            )
          ) {
            after.push({ keep: index })
            output.push(input[index]!)
            origins.push(index)
          } else {
            const mapped = dshMessageToPi(
              message,
              event.time,
              names,
              bundle.images.toPi,
            ) as AgentMessage | undefined
            if (!mapped) throw new Error(`dcp: cannot project ${event.type}`)
            after.push({
              message: mapped,
              ...(index === undefined ? {} : { origin: index }),
            })
            output.push(mapped)
            origins.push(index)
          }
        }
        const changed =
          input.length !== output.length ||
          input.some(
            (message, index) =>
              fingerprint(message) !== fingerprint(output[index]!),
          )
        const events = session.snapshotEvents()
        const transaction: Transaction | undefined = changed
          ? {
              version: 1,
              createdAt: Date.now(),
              before: input.map(fingerprint),
              after,
              tokensBefore: outcome?.before ?? tokensBefore,
              tokensAfter: bundle.meter.measure(session).totalTokens,
              info: compactionInfo(
                {
                  trigger,
                  tokensBefore: outcome?.before ?? tokensBefore,
                  tokensAfter: bundle.meter.measure(session).totalTokens,
                  messagesBefore: input.length,
                  messagesAfter: output.length,
                  durationMs: performance.now() - started,
                },
                events,
                engineInfo(this.config.compactionEngine),
              ),
              ...(this.config.audit ? { events } : {}),
            }
          : undefined
        return {
          messages: output,
          origins,
          transaction: persisted ?? transaction,
          failure,
          events,
          outcome,
          persisted: Boolean(persisted),
        }
      }
      bundle.flush = async () => {
        const result = render()
        if (result.transaction) {
          this.pi.appendEntry(JOURNAL, result.transaction)
          persisted = result.transaction
        }
      }
      if (!this.agent)
        this.agent = {
          session,
          options: { provider: model.provider, model: model.id },
          runMaintenance: (task) => task(operationSignal),
        }
      this.agent.session = session
      this.agent.options = routeOptions
      // The bridge and pi compaction controller already own the exclusive slot.
      // We deliberately do not emulate DSH's queue-during-maintenance feature.
      this.agent.runMaintenance = (task) => task(operationSignal)
      if (trigger === 'manual') closeTurn(session, state)
      try {
        outcome = await executeCompaction(
          bundle,
          this.agent,
          trigger,
          operationSignal,
        )
        // This is the adapter's request-admission failure, handled by the unmodified
        // upstream image-offload listener. Each pass must make durable progress.
        while (trigger !== 'manual') {
          operationSignal.throwIfAborted()
          const surface = session.surface.nodes
            .map((seq) => session.deriveEventMessage(session.eventAt(seq)!))
            .filter(Boolean)
          try {
            bundle.images.assertRequest(surface, model)
            break
          } catch (error) {
            if (
              !(error instanceof bundle.LlmError) ||
              error.code !== IMAGE_OFFLOAD_REQUIRED_CODE
            )
              throw error
            const revision = session.seq
            const retry = await bundle.requestFailure(this.agent, operationSignal, error.failure)
            if (!retry || session.seq === revision)
              throw error
          }
        }
      } catch (error) {
        failure = error
      }
      const result = render()
      if (operationSignal.aborted) {
        // Upstream offload/prune decisions already committed remain durable on cancellation.
        if (result.transaction && !result.persisted)
          this.pi.appendEntry(JOURNAL, result.transaction)
        operationSignal.throwIfAborted()
      }
      this.lastTokens = bundle.meter.measure(session).totalTokens
      if (failure && !result.transaction) throw failure
      return result
    } finally {
      this.running = false
      bundle.flush = undefined
      leave?.()
    }
  }

  replay(messages: readonly AgentMessage[]): AgentMessage[] {
    return replay(messages, this.records())
  }

  async context(
    messages: readonly AgentMessage[],
    signal?: AbortSignal,
  ): Promise<AgentMessage[]> {
    const current = replayWithTransactions(messages, this.records())
    const result = await this.run(current, signal, false)
    if (result.transaction && !result.persisted)
      this.pi.appendEntry(JOURNAL, result.transaction)
    if (result.failure)
      this.ctx.ui.notify(
        `dcp: kept committed context changes; operation failed: ${String(result.failure)}`,
        'warning',
      )
    return result.messages
  }

  /** Manual/host compaction is committed as a normal pi compaction entry. */
  async prepareNative(
    event: SessionBeforeCompactEvent,
  ): Promise<CompactionResult | undefined> {
    const projection = this.ctx.sessionManager.buildSessionProjection()
    const raw: AgentMessage[] = projection.messages.filter(
      (message) => message.role !== 'system',
    )
    const current = replayWithTransactions(raw, this.records())
    const result = await this.run(
      current,
      event.signal,
      true,
      event.customInstructions,
      event.reason === 'overflow' ? 'overflow' : 'manual',
    )
    if (result.failure) {
      if (
        result.transaction &&
        !result.persisted &&
        (result.failure as { code?: string }).code !== 'persistence'
      )
        this.pi.appendEntry(JOURNAL, result.transaction)
      throw result.failure
    }
    const firstOriginal = result.origins.findIndex(
      (index) => index !== undefined,
    )
    if (!result.transaction || firstOriginal === 0) return undefined
    const whole = firstOriginal < 0
    if (whole && (result.messages.length !== 1 || !result.transaction.info?.summaries)) return undefined
    // Map across earlier journal rewrites before locating the exact Pi entry.
    const sourceIndex = whole ? undefined : current.origins[result.origins[firstOriginal]!]
    const kept = sourceIndex === undefined ? undefined : raw[sourceIndex]
    const owner = kept && projection.entries.find(entry => entry.messages.includes(kept))
    if (!whole && !owner)
      throw new Error(
        'dcp: retained boundary no longer belongs to the current pi projection',
      )
    const summary = convertToLlm(whole ? result.messages : result.messages.slice(0, firstOriginal))
      .map((message) =>
        typeof message.content === 'string'
          ? message.content
          : message.content
              .filter((block) => block.type === 'text')
              .map((block) => block.text)
              .join('\n'),
      )
      .join('\n\n')
    return {
      summary,
      // Pi forwards the hook result to appendCompaction, whose null boundary
      // keeps no earlier entries. CompactionResult still declares only string.
      firstKeptEntryId: (owner?.sourceEntry.id ?? null) as string,
      tokensBefore: event.preparation.tokensBefore,
      estimatedTokensAfter: result.transaction.tokensAfter,
      details: {
        ...compactionDetails(result.transaction.info),
        ...(this.config.audit ? { events: result.events } : {}),
      },
    }
  }

  /** Fold request-time changes into pi's native projection at a safe boundary. */
  boundaryEntries(): SessionBoundaryDraft[] {
    const projection = this.ctx.sessionManager.buildSessionProjection()
    const raw: AgentMessage[] = projection.messages.filter(
      (message) => message.role !== 'system',
    )
    const replayed = replayWithTransactions(raw, this.records())
    const current = replayed.messages
    const checkpoint = [...replayed.applied]
      .reverse()
      .find((record) =>
        record.info
          ? record.info.summaries > 0
          : record.after.some(
              (slot) =>
                'message' in slot &&
                JSON.stringify(slot.message).includes('<compacted-summary>'),
            ),
      )
    const drafts: SessionBoundaryDraft[] = []
    for (const entry of projection.entries) {
      if (entry.sourceEntry.type !== 'message') continue
      for (const original of entry.messages) {
        if (
          !['user', 'assistant', 'toolResult', 'custom'].includes(
            original.role,
          ) ||
          !('content' in original)
        )
          continue
        const rawIndex = raw.indexOf(original)
        const replacementIndex = replayed.origins.indexOf(rawIndex)
        // Older journals do not record origins for rewritten tool results.
        const replacement =
          replacementIndex >= 0
            ? current[replacementIndex]
            : original.role === 'toolResult'
              ? current.find(
                  (message) =>
                    message.role === 'toolResult' &&
                    message.toolCallId === original.toolCallId,
                )
              : undefined
        if (
          replacement &&
          'content' in replacement &&
          fingerprint(replacement) !== fingerprint(original)
        )
          drafts.push({
            type: 'context_edit',
            targetId: entry.sourceEntry.id,
            replacement: { content: replacement.content },
          })
      }
    }
    const head = current[0]
    const firstKept = current.findIndex((message) => raw.includes(message))
    const whole = current.length === 1 && firstKept < 0 && Boolean(checkpoint?.info?.summaries)
    if (
      head?.role === 'user' &&
      JSON.stringify(head.content).includes('<compacted-summary>') &&
      (whole || firstKept > 0)
    ) {
      const owner = whole ? undefined : projection.entries.find((entry) =>
        entry.messages.includes(current[firstKept]!),
      )
      if (whole || (owner && owner.sourceEntry.type !== 'compaction')) {
        const summary = convertToLlm(whole ? current : current.slice(0, firstKept))
          .map((message) =>
            typeof message.content === 'string'
              ? message.content
              : message.content
                  .filter((block) => block.type === 'text')
                  .map((block) => block.text)
                  .join('\n'),
          )
          .join('\n\n')
        drafts.push({
          type: 'compaction',
          summary,
          firstKeptEntryId: owner?.sourceEntry.id ?? null,
          details: {
            ...compactionDetails(checkpoint?.info),
            source: 'request-checkpoint',
          },
        })
      }
    }
    return drafts
  }

  noteAgentEnd(event: { messages: AgentMessage[] }): void {
    const message = [...event.messages]
      .reverse()
      .find((message) => message.role === 'assistant')
    if (!message || message.role !== 'assistant') return
    const overflow = message.stopReason === 'error' && isContextOverflow(message)
    this.overflowPending = overflow
    if (!overflow && this.bundle && this.agent)
      void this.bundle.then((bundle) =>
        bundle.ctx.emit('agent/status', { agent: this.agent, status: 'idle' }),
      )
  }
  recoveredByHost(): void {
    this.overflowPending = false
  }
  async recoverOverflow(signal?: AbortSignal): Promise<boolean> {
    if (!this.overflowPending) return false
    this.overflowPending = false
    const current = replayWithTransactions(this.snapshotMessages(), this.records())
    const result = await this.run(current, signal, true, undefined, 'overflow')
    if (!result.transaction || !result.outcome?.retry) return false
    if (!result.persisted) this.pi.appendEntry(JOURNAL, result.transaction)
    return true
  }
  async close(): Promise<void> {
    if (this.bundle) {
      const bundle = await this.bundle
      await bundle.ctx.fiber.dispose()
      this.bundle = undefined
      this.agent = undefined
    }
  }
  summaryModelStatus(): string {
    const { policy } = this.config
    const overrides = policy.modelPolicies?.filter(
      (entry) => entry.summarizationProvider !== undefined,
    ).length ?? 0
    const suffix = overrides ? ` (${overrides} per-model overrides)` : ''
    return `Summary model default: ${summaryModelLabel(policy)}${suffix}`
  }

  status(): string {
    const dshInfo = engineInfo(this.config.compactionEngine)
    let policy: string
    try {
      const limits = budget(this.host(), this.config.policy, this.config.compactionEngine)
      policy = limits
        ? `window=${limits.contextWindow} threshold=${limits.threshold} ${limits.quote === undefined ? 'retain=' + limits.retain : 'quote=' + limits.quote}` +
          (limits.minSummary === undefined ? '' : ` headroom=${limits.headroom} minSummary=${limits.minSummary}`)
        : 'no model selected'
    } catch (error) {
      policy = `policy unavailable: ${String(error)}; configure .pi/dcp.json for this model`
    }
    return `dcp v${packageInfo.dcpVersion} (dsh-compact-pi) | DSH ${dshInfo.version} [${this.config.compactionEngine && this.config.compactionEngine !== 'latest' ? 'pinned' : 'latest'}] (${dshInfo.commit.slice(0, 12)})\ncheckpoints=${this.records().length}; tokens~${this.lastTokens}\n${policy}\n${this.summaryModelStatus()}\nSummary prompt: ${this.config.summaryPrompt?.mode ?? 'native'}\nCompatibility: fixed model; text/tools/images; no input during compaction\nHost: real Cordis plugins, unmodified source snapshot\nPersistence: pi append-only log (current branch)`
  }
}
