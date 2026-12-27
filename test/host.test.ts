/** Real pi session manager + real DSH services; only provider calls are stubbed. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  SessionManager,
  createReadTool,
  type ExtensionContext,
} from '@earendil-works/pi-coding-agent'
import type { AgentMessage } from '@earendil-works/pi-agent-core'
import { DshBridge, JOURNAL, fingerprint, readTransactions } from '../src/bridge.ts'
import { engineVersions } from '../src/dsh/engines.ts'
import { loadConfig } from '../src/config.ts'

const usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
}
const user = (text: string): any => ({
  role: 'user',
  content: text,
  timestamp: Date.now(),
})
const assistant = (text: string): any => ({
  role: 'assistant',
  api: 'openai-completions',
  provider: 'fake',
  model: 'fake',
  content: [{ type: 'text', text }],
  usage,
  stopReason: 'stop',
  timestamp: Date.now(),
})
function setup(window = 6000) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dcp-host-'))
  let manager = SessionManager.create(dir, dir)
  const calls: any[] = []
  const ctx: any = {
    cwd: dir,
    model: {
      provider: 'fake',
      id: 'fake',
      contextWindow: window,
      maxTokens: 1024,
    },
    sessionManager: manager,
    modelRegistry: {
      find: () => ctx.model,
      complete: async (_model: any, context: any, options: any) => {
        calls.push({ context, options })
        return {
          ...assistant('COMPACTED SUMMARY'),
          usage: { ...usage, input: 10, output: 2, totalTokens: 12 },
        }
      },
    },
    getSystemPrompt: () => 'SYSTEM PROMPT',
    ui: { notify: () => {} },
    signal: undefined,
  }
  const api: any = {
    appendEntry: (type: string, data: any) =>
      manager.appendCustomEntry(type, data),
    getAllTools: () => [],
    getActiveTools: () => [],
  }
  const bridge = (compactionEngine: typeof engineVersions[number] | 'latest' = 'latest') =>
    new DshBridge(api, ctx, {
      compactionEngine,
      policy: { headroomTokens: 512, retainTokens: 256, maxTokens: 1024 },
      audit: true,
    })
  return {
    dir,
    ctx,
    api,
    calls,
    bridge,
    get manager() {
      return manager
    },
    reload() {
      manager = SessionManager.open(manager.getSessionFile()!)
      ctx.sessionManager = manager
    },
    cleanup() {
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

test('summary uses the last model that answered, not the current request route', async () => {
  const h = setup()
  const bridge = h.bridge()
  try {
    const previous = { ...h.ctx.model, provider: 'previous', id: 'answered' }
    h.ctx.modelRegistry.find = (provider: string, id: string) =>
      [previous, h.ctx.model].find((m) => m.provider === provider && m.id === id)
    const notices: string[] = []
    h.ctx.ui.notify = (message: string) => notices.push(message)
    const complete = h.ctx.modelRegistry.complete
    const routes: string[] = []
    h.ctx.modelRegistry.complete = (model: typeof previous, context: any, options: any) => {
      routes.push(`${model.provider}/${model.id}`)
      return complete(model, context, options)
    }
    h.manager.appendMessage(user('old history '.repeat(3000)))
    h.manager.appendMessage({
      ...assistant('previous answer'),
      provider: previous.provider,
      model: previous.id,
    })
    h.manager.appendMessage(user('next request '.repeat(200)))
    const output = await bridge.context(h.manager.buildSessionProjection().messages)
    assert.deepEqual(routes, ['previous/answered'], notices.join('\n'))
    assert.match(JSON.stringify(output), /COMPACTED SUMMARY/)
  } finally {
    await bridge.close()
    h.cleanup()
  }
})

test('configured summary prompt changes only the final compaction request message', async () => {
  const prompts = new Map<string, { text: string; prefix: unknown[]; systemPrompt: string }>()
  const text = 'Record corrections together with the task they apply to.'
  for (const summaryPrompt of [
    undefined,
    { mode: 'native', text: 'Inactive custom text must not reach the model' },
    { mode: 'override', text },
    { mode: 'append', text },
  ]) {
    const h = setup(20000)
    let bridge: DshBridge | undefined
    try {
      await mkdir(path.join(h.dir, '.pi'))
      await writeFile(path.join(h.dir, '.pi/dcp.json'), JSON.stringify({
        policy: { headroomTokens: 512, retainTokens: 256, maxTokens: 1024 },
        summaryPrompt,
      }))
      bridge = new DshBridge(h.api, h.ctx, await loadConfig(h.dir))
      h.manager.appendMessage(user('First task'))
      h.manager.appendMessage(assistant('Completed first task'))
      h.manager.appendMessage(user('Second task '.repeat(1000)))
      h.manager.appendMessage(assistant('Latest answer'))
      const checkpoint = await bridge.prepareNative({
        reason: 'manual',
        signal: new AbortController().signal,
        preparation: { tokensBefore: 5000 },
      } as any)
      assert.ok(checkpoint)
      assert.match(checkpoint.summary, /COMPACTED SUMMARY/)
      assert.equal(h.calls.length, 1)
      const { messages, systemPrompt } = h.calls[0].context
      const directive = messages.at(-1)
      assert.equal(directive.role, 'user')
      assert.equal(directive.content[0].type, 'text')
      const prefix = messages.slice(0, -1).map(({ timestamp, ...message }: any) => message)
      assert.match(JSON.stringify(prefix), /First task/)
      prompts.set(summaryPrompt?.mode ?? 'default', {
        text: directive.content[0].text,
        prefix,
        systemPrompt,
      })
    } finally {
      await bridge?.close()
      h.cleanup()
    }
  }
  const native = prompts.get('default')
  assert.ok(native)
  assert.match(native.text, /CONTEXT CHECKPOINT COMPACTION/)
  assert.deepEqual(prompts.get('native'), native)
  assert.deepEqual(prompts.get('override'), { ...native, text })
  assert.deepEqual(prompts.get('append'), { ...native, text: native.text + '\n\n' + text })
})

test('prune-only progress is durable across restart and preserves metadata', async () => {
  const h = setup()
  try {
    h.manager.appendMessage(user('read'))
    h.manager.appendMessage({
      ...assistant(''),
      content: [{ type: 'toolCall', id: 'call', name: 'read', arguments: {} }],
    })
    h.manager.appendMessage({
      role: 'toolResult',
      toolCallId: 'call',
      toolName: 'read',
      content: [{ type: 'text', text: 'x'.repeat(20000) }],
      isError: false,
      timestamp: Date.now(),
      details: { keep: true },
    } as any)
    h.manager.appendMessage(user('continue'))
    const before = h.manager.buildSessionProjection().messages
    const out = await h.bridge('0.4.0-alpha.1').context(before)
    assert.equal(h.calls.length, 0)
    assert.ok(JSON.stringify(out).length < 10000)
    const journal = h.manager
      .getEntries()
      .find((e) => e.type === 'custom' && e.customType === JOURNAL) as any
    assert.ok(
      journal.data.events.some((e: any) => e.type === 'compaction/prune'),
    )
    const drafts = h.bridge().boundaryEntries()
    assert.equal(drafts.length, 1)
    assert.equal(drafts[0].type, 'context_edit')
    for (const draft of drafts)
      if (draft.type === 'context_edit')
        h.manager.appendContextEdit(draft.targetId, draft.replacement)
    assert.deepEqual(h.manager.buildSessionProjection().messages, out)
    h.reload()
    assert.deepEqual(
      h.bridge().replay(h.manager.buildSessionProjection().messages),
      out,
    )
    assert.ok(
      readFileSync(h.manager.getSessionFile()!, 'utf8').includes(
        'x'.repeat(20000),
      ),
      'raw log remains intact',
    )
  } finally {
    h.cleanup()
  }
})

test('automatic summaries retain new answers, signed thinking, injected custom messages and restart replay', async () => {
  const h = setup()
  try {
    h.manager.appendMessage(user('old question '.repeat(2000)))
    h.manager.appendMessage(assistant('old answer '.repeat(200)))
    const latest = {
      ...assistant('LATEST ANSWER'),
      content: [
        {
          type: 'thinking',
          thinking: 'private plan',
          thinkingSignature: 'signature',
        },
        { type: 'text', text: 'LATEST ANSWER' },
      ],
    }
    h.manager.appendMessage(latest)
    const injected: any = {
      role: 'custom',
      customType: 'test',
      content: 'INJECTED GUIDANCE',
      display: false,
      timestamp: Date.now(),
    }
    const input = [...h.manager.buildSessionProjection().messages, injected]
    const out = await h.bridge().context(input)
    assert.ok(h.calls.length >= 1)
    assert.ok(JSON.stringify(out).includes('COMPACTED SUMMARY'))
    assert.ok(
      out.includes(latest) || JSON.stringify(h.calls).includes('LATEST ANSWER'),
    )
    assert.equal(
      out.at(-1),
      injected,
      'unmodified injected tail keeps its identity',
    )
    assert.ok(
      readFileSync(h.manager.getSessionFile()!, 'utf8').includes(
        'LATEST ANSWER',
      ),
    )
    assert.equal(h.calls[0].context.systemPrompt, 'SYSTEM PROMPT')
    const extra = user('another question')
    const replayed = h.bridge().replay([...input, extra])
    assert.deepEqual(replayed, [...out, extra])
  } finally {
    h.cleanup()
  }
})

test('branching before a checkpoint and context edits invalidate its replay', async () => {
  const h = setup()
  try {
    const root = h.manager.appendMessage(user('old '.repeat(6000)))
    h.manager.appendMessage(assistant('tail '.repeat(300)))
    const input = h.manager.buildSessionProjection().messages
    const compacted = await h.bridge().context(input)
    const checkpoint = h.manager
      .getEntries()
      .find((e) => e.type === 'custom' && e.customType === JOURNAL) as any
    assert.ok(checkpoint)
    h.manager.branch(checkpoint.parentId)
    h.manager.appendCustomEntry('zcp/transaction-v1', checkpoint.data)
    assert.deepEqual(h.bridge().replay(input), compacted)
    h.manager.branch(root)
    h.manager.appendMessage(user('NEW BRANCH'))
    const fresh = h.manager.buildSessionProjection().messages
    assert.deepEqual(h.bridge().replay(fresh), fresh)
    h.manager.appendContextEdit(root, {
      role: 'user',
      content: 'EDITED',
      timestamp: Date.now(),
    } as any)
    const edited = h.manager.buildSessionProjection().messages
    assert.deepEqual(h.bridge().replay(edited), edited)
  } finally {
    h.cleanup()
  }
})

test('manual host compaction includes the latest answer and commits a real pi checkpoint', async () => {
  const h = setup(20000)
  try {
    h.manager.appendMessage(user('old '.repeat(3000)))
    h.manager.appendMessage(assistant('latest answer'))
    const before = h.manager.buildSessionProjection().messages
    const result = await h.bridge().prepareNative({
      reason: 'manual',
      signal: new AbortController().signal,
      preparation: { tokensBefore: 5000 },
    } as any)
    assert.ok(result)
    assert.equal((result.details as any).dcp.trigger, 'manual')
    assert.equal((result.details as any).dcp.summaries, 1)
    assert.deepEqual((result.details as any).dcp.targets, ['fake/fake'])
    const id = h.manager.appendCompaction(
      result.summary,
      result.firstKeptEntryId,
      result.tokensBefore,
      result.details,
      true,
    )
    assert.ok(id)
    const projected = h.manager.buildSessionProjection().messages
    assert.ok(JSON.stringify(projected).includes('COMPACTED SUMMARY'))
    assert.ok(JSON.stringify(projected).includes('latest answer'))
    h.reload()
    assert.deepEqual(h.manager.buildSessionProjection().messages, projected)
    assert.ok(before.length === 2)
  } finally {
    h.cleanup()
  }
})

test('abort and truncated summary never commit a checkpoint', async () => {
  const h = setup()
  try {
    h.manager.appendMessage(user('old '.repeat(6000)))
    h.manager.appendMessage(assistant('tail '.repeat(300)))
    const bridge = h.bridge()
    const controller = new AbortController()
    controller.abort()
    await assert.rejects(
      bridge.context(
        h.manager.buildSessionProjection().messages,
        controller.signal,
      ),
    )
    h.ctx.modelRegistry.complete = async () => ({
      ...assistant('partial'),
      stopReason: 'length',
    })
    const original = h.manager.buildSessionProjection().messages
    assert.deepEqual(await bridge.context(original), original)
    assert.equal(
      h.manager.getEntries().filter((e) => e.type === 'custom').length,
      0,
    )
  } finally {
    h.cleanup()
  }
})

test('overflow fallback has a bounded retry budget; output length alone is not overflow', async () => {
  const h = setup(20000)
  try {
    h.manager.appendMessage(user('old '.repeat(3000)))
    h.manager.appendMessage(assistant('tail '.repeat(300)))
    const bridge = h.bridge()
    bridge.noteAgentEnd({
      messages: [{ ...assistant(''), stopReason: 'length' }],
    })
    assert.equal(bridge.overflowPending, false)
    const error = {
      ...assistant(''),
      stopReason: 'error',
      errorMessage: 'context_length_exceeded',
    }
    bridge.noteAgentEnd({ messages: [error] })
    assert.equal(await bridge.recoverOverflow(), true)
    bridge.noteAgentEnd({ messages: [error] })
    assert.equal(await bridge.recoverOverflow(), false)
  } finally {
    h.cleanup()
  }
})

test('in-flight cancellation leaves the session untouched', async () => {
  const h = setup()
  try {
    h.manager.appendMessage(user('old '.repeat(6000)))
    h.manager.appendMessage(assistant('tail '.repeat(300)))
    const controller = new AbortController()
    h.ctx.modelRegistry.complete = async (
      _model: any,
      _context: any,
      options: any,
    ) => {
      assert.equal(options.signal, controller.signal)
      controller.abort(new Error('cancelled by user'))
      return assistant('summary arrived after cancellation')
    }
    await assert.rejects(
      h
        .bridge()
        .context(
          h.manager.buildSessionProjection().messages,
          controller.signal,
        ),
      /cancelled/,
    )
    assert.equal(
      h.manager.getEntries().filter((e) => e.type === 'custom').length,
      0,
    )
  } finally {
    h.cleanup()
  }
})

for (const engine of ['0.4.0-alpha.1', '0.4.0-rc.1'] as const)
test(engine + ' persists only committed changes on pressure summary failure', async () => {
  const h = setup()
  try {
    h.manager.appendMessage(user('x'.repeat(20000)))
    h.manager.appendMessage({
      ...assistant(''),
      content: [{ type: 'toolCall', id: 'call', name: 'read', arguments: {} }],
    })
    h.manager.appendMessage({
      role: 'toolResult',
      toolCallId: 'call',
      toolName: 'read',
      content: [{ type: 'text', text: 'y'.repeat(20000) }],
      isError: false,
      timestamp: Date.now(),
    })
    h.manager.appendMessage(assistant('tool handled'))
    h.manager.appendMessage(user('tail'))
    let attempts = 0
    h.ctx.modelRegistry.complete = async () => {
      attempts++
      throw new Error('provider unavailable')
    }
    const input = h.manager.buildSessionProjection().messages
    const bridge = h.bridge(engine)
    const output = await bridge.context(input)
    await bridge.close()
    assert.equal(attempts, 1)
    if (engine === '0.4.0-rc.1') {
      assert.deepEqual(output, input)
      assert.equal(readTransactions(h.manager.getBranch()).length, 0)
      return
    }
    assert.ok(JSON.stringify(output).length < JSON.stringify(input).length)
    const record = h.manager
      .getEntries()
      .find((e) => e.type === 'custom') as any
    assert.ok(record.data.tokensBefore > record.data.tokensAfter)
    h.reload()
    assert.deepEqual(
      h.bridge().replay(h.manager.buildSessionProjection().messages),
      output,
    )
  } finally {
    h.cleanup()
  }
})

test('branch changes while the summarizer is running cannot commit on the new branch', async () => {
  const h = setup()
  try {
    const root = h.manager.appendMessage(user('old '.repeat(6000)))
    h.manager.appendMessage(assistant('tail '.repeat(300)))
    h.ctx.modelRegistry.complete = async () => {
      h.manager.branch(root)
      return assistant('summary')
    }
    await assert.rejects(
      h.bridge().context(h.manager.buildSessionProjection().messages),
      /branch changed/,
    )
    assert.equal(
      h.manager.getEntries().filter((e) => e.type === 'custom').length,
      0,
    )
  } finally {
    h.cleanup()
  }
})

test('tool schemas and signed reasoning reach the auxiliary request without losing tail metadata', async () => {
  const h = setup(20000)
  try {
    h.api.getActiveTools = () => ['read']
    h.api.getAllTools = () => [
      {
        name: 'read',
        description: 'Read a file',
        parameters: {
          type: 'object',
          properties: { path: { type: 'string' } },
        },
      },
    ]
    h.manager.appendMessage(user('old '.repeat(2000)))
    h.manager.appendMessage({
      ...assistant(''),
      content: [
        { type: 'thinking', thinking: 'plan', thinkingSignature: 'SIGNED' },
        { type: 'text', text: 'answer' },
      ],
    })
    h.manager.appendMessage(user('tail'))
    await h.bridge().prepareNative({
      reason: 'manual',
      signal: new AbortController().signal,
      preparation: { tokensBefore: 10000 },
    } as any)
    assert.equal(h.calls[0].context.tools[0].name, 'read')
    assert.ok(JSON.stringify(h.calls[0].context.messages).includes('SIGNED'))
  } finally {
    h.cleanup()
  }
})

test('real TypeBox schemas are persisted as wire JSON for automatic and manual compaction', async () => {
  const h = setup()
  try {
    const read = createReadTool(h.dir)
    const schema = read.parameters
    const wireSchema = JSON.parse(JSON.stringify(schema))
    h.api.getActiveTools = () => ['read']
    h.api.getAllTools = () => [read]
    h.manager.appendMessage(user('old '.repeat(6000)))
    h.manager.appendMessage(assistant('retained answer '.repeat(150)))
    const bridge = h.bridge()
    await bridge.context(h.manager.buildSessionProjection().messages)
    const record = h.manager
      .getEntries()
      .find(
        (entry) => entry.type === 'custom' && entry.customType === JOURNAL,
      ) as any
    assert.ok(record)
    const header = record.data.events.find(
      (event: any) => event.type === 'request/header',
    ).data.header
    assert.deepEqual(header.tools[0].parameters, wireSchema)
    assert.deepEqual(h.calls[0].context.tools[0].parameters, wireSchema)
    assert.ok(
      Reflect.ownKeys(schema).includes('~kind'),
      'normalization leaves the live TypeBox schema untouched',
    )
    assert.ok(Reflect.ownKeys(schema.properties.offset).includes('~optional'))

    // Use fresh raw history so manual compaction has a useful prefix to shrink.
    h.manager.appendMessage(user('more '.repeat(4000)))
    h.manager.appendMessage(assistant('newest answer'))
    const manual = await bridge.prepareNative({
      reason: 'manual',
      signal: new AbortController().signal,
      preparation: { tokensBefore: 10000 },
    } as any)
    assert.ok(manual)
    assert.deepEqual(h.calls.at(-1).context.tools[0].parameters, wireSchema)
  } finally {
    h.cleanup()
  }
})

test('automatic native checkpoint retains compact provenance with audit disabled', async () => {
  const h = setup()
  try {
    h.manager.appendMessage(user('old '.repeat(6000)))
    h.manager.appendMessage(assistant('tail '.repeat(300)))
    const bridge = new DshBridge(h.api, h.ctx, {
      policy: { headroomTokens: 512, retainTokens: 256, maxTokens: 1024 },
      audit: false,
    })
    await bridge.context(h.manager.buildSessionProjection().messages)
    const record = h.manager
      .getEntries()
      .find(
        (entry) => entry.type === 'custom' && entry.customType === JOURNAL,
      ) as any
    assert.equal(record.data.events, undefined)
    assert.equal(record.data.info.trigger, 'pressure')
    const draft = bridge
      .boundaryEntries()
      .find((entry) => entry.type === 'compaction')!
    assert.equal(draft.type, 'compaction')
    if (draft.type !== 'compaction') throw new Error('missing checkpoint')
    assert.deepEqual((draft.details as any).dcp, record.data.info)
    h.manager.appendCompaction(
      draft.summary,
      draft.firstKeptEntryId,
      record.data.tokensBefore,
      draft.details,
      true,
    )
    h.reload()
    const persisted = h.manager
      .getEntries()
      .find((entry) => entry.type === 'compaction') as any
    assert.equal(
      persisted.details.dcp.pluginVersion,
      record.data.info.pluginVersion,
    )
    assert.ok(!persisted.summary.includes('事务耗时'))
  } finally {
    h.cleanup()
  }
})

test('summary calls inherit DSH headroom defaults and honor explicit global/model output budgets', async () => {
  for (const { policy, expected } of [
    { policy: {}, expected: 65536 },
    { policy: { headroomTokens: 24000 }, expected: 24000 },
    { policy: { headroomTokens: 24000, maxTokens: 32000 }, expected: 32000 },
    {
      policy: {
        modelPolicies: [
          { provider: 'fake', model: 'fake', headroomTokens: 28000 },
        ],
      },
      expected: 28000,
    },
    {
      policy: {
        modelPolicies: [
          {
            provider: 'fake',
            model: 'fake',
            headroomTokens: 28000,
            maxTokens: 36000,
          },
        ],
      },
      expected: 36000,
    },
  ]) {
    const h = setup(1_000_000)
    try {
      h.ctx.model.maxTokens = 131072
      h.manager.appendMessage(user('older request '.repeat(1000)))
      h.manager.appendMessage(assistant('latest answer'))
      const bridge = new DshBridge(h.api, h.ctx, { policy, audit: false })
      const result = await bridge.prepareNative({
        reason: 'manual',
        signal: new AbortController().signal,
        preparation: { tokensBefore: 10000 },
      } as any)
      assert.ok(result)
      assert.equal(h.calls.length, 1)
      assert.equal(h.calls[0].options.maxTokens, expected)
    } finally {
      h.cleanup()
    }
  }
})

test('unsupported attachments, virtual routing and manual instructions preserve the original pi history', async () => {
  const h = setup(200000)
  try {
    h.manager.appendMessage(user('older '.repeat(3000)))
    h.manager.appendMessage(assistant('tail'))
    const input = h.manager.buildSessionProjection().messages
    const bridge = h.bridge()
    const image: any = {
      role: 'user',
      content: [{ type: 'file', data: 'aGVsbG8=', mimeType: 'application/pdf' }],
      timestamp: 1,
    }
    await assert.rejects(bridge.context([...input, image]), /unsupported attachment/)
    h.ctx.model.api = 'pi-virtual'
    await assert.rejects(bridge.context(input), /virtual routing/)
    h.ctx.model.api = 'openai-completions'
    await assert.rejects(
      bridge.prepareNative({
        reason: 'manual',
        signal: new AbortController().signal,
        customInstructions: 'extra',
        preparation: { tokensBefore: 10000 },
      } as any),
      /argument-free/,
    )
    assert.equal(h.calls.length, 0)
    assert.deepEqual(h.manager.buildSessionProjection().messages, input)
    assert.equal(
      h.manager.getEntries().filter((entry) => entry.type === 'custom').length,
      0,
    )
    await bridge.close()
  } finally {
    h.cleanup()
  }
})

test('manual flush is a real pi journal commit and persistence failure cannot report success', async () => {
  const h = setup(200000)
  try {
    h.manager.appendMessage(user('older '.repeat(3000)))
    h.manager.appendMessage(assistant('tail'))
    const original = h.manager.buildSessionProjection().messages
    const bridge = h.bridge()
    h.api.appendEntry = () => {
      throw new Error('disk unavailable')
    }
    await assert.rejects(
      bridge.prepareNative({
        reason: 'manual',
        signal: new AbortController().signal,
        preparation: { tokensBefore: 10000 },
      } as any),
      (error: any) =>
        error.code === 'persistence' &&
        error.cause?.message === 'disk unavailable',
    )
    assert.deepEqual(h.manager.buildSessionProjection().messages, original)
    assert.equal(
      h.manager.getEntries().filter((entry) => entry.type === 'custom').length,
      0,
    )
    await bridge.close()
  } finally {
    h.cleanup()
  }
})

test('engine switches in either direction replay a committed checkpoint and use the new engine', async () => {
  const versions = engineVersions
  for (const native of [true, false]) for (const first of versions) for (const second of versions) {
    if (second === first) continue
    const h = setup(20000)
    const config = { policy: { headroomTokens: 512, retainTokens: 256, maxTokens: 1024 }, audit: true }
    const event = {
      reason: 'manual',
      signal: new AbortController().signal,
      preparation: { tokensBefore: 5000 },
    } as any
    const older = new DshBridge(h.api, h.ctx, { ...config, compactionEngine: first })
    const newer = new DshBridge(h.api, h.ctx, { ...config, compactionEngine: second })
    try {
      h.manager.appendMessage(user('earlier conversation '.repeat(1200)))
      h.manager.appendMessage(assistant('old answer'))
      const checkpoint = await older.prepareNative(event)
      assert.ok(checkpoint)
      assert.equal((checkpoint.details as any).dcp.dshVersion, first)
      if (native) h.manager.appendCompaction(checkpoint.summary, checkpoint.firstKeptEntryId,
        checkpoint.tokensBefore, checkpoint.details, true)
      await older.close()
      h.reload()
      const replayed = newer.replay(h.manager.buildSessionProjection().messages)
      assert.match(JSON.stringify(replayed), /COMPACTED SUMMARY/)
      h.manager.appendMessage(user('additional context '.repeat(1200)))
      h.manager.appendMessage(assistant('new answer'))
      const next = await newer.prepareNative(event)
      assert.ok(next)
      assert.equal((next.details as any).dcp.dshVersion, second)
      assert.match(JSON.stringify(h.calls.at(-1).context.messages), /COMPACTED SUMMARY/)
    } finally {
      await older.close()
      await newer.close()
      h.cleanup()
    }
  }
})

test('RC1 manual compaction keeps the right occurrence of identical answers after resume', async () => {
  const h = setup(20000)
  const bridge = new DshBridge(h.api, h.ctx, { compactionEngine: '0.3.0-rc.1', policy: {}, audit: true })
  try {
    for (const message of [user('继续'), assistant('好的'), user('old '.repeat(3000)), assistant('好的'), user('继续')])
      h.manager.appendMessage(message)
    const last = h.manager.appendMessage(assistant('好的'))
    const draft = await bridge.prepareNative({
      reason: 'manual', signal: new AbortController().signal, preparation: { tokensBefore: 5000 },
    } as any)
    assert.ok(draft)
    assert.equal(draft.firstKeptEntryId, last)
    h.manager.appendCompaction(draft.summary, last, draft.tokensBefore, draft.details, true)
    h.reload()
    assert.equal(h.manager.buildSessionProjection().messages.length, 2)
  } finally {
    await bridge.close()
    h.cleanup()
  }
})

test('fingerprints preserve tool argument timestamps and invalid journals cannot replay', () => {
  const call = (timestamp: number) => ({ ...assistant(''), content: [{ type: 'toolCall', arguments: { timestamp } }] })
  assert.equal(fingerprint(call(1)), fingerprint({ ...call(1), timestamp: 0 }))
  assert.notEqual(fingerprint(call(1)), fingerprint(call(2)))
  for (const after of [[null], [{ keep: 1 }], [{ keep: 0, message: user('bad') }]]) {
    assert.deepEqual(readTransactions([{ type: 'custom', customType: JOURNAL, id: 'invalid',
      data: { version: 1, before: ['hash'], after } } as any]), [])
  }
})

test('existing latest settings advance to 0.4 RC1 while exact pins survive loading unchanged', async () => {
  for (const selection of ['latest', ...engineVersions] as const) {
    const h = setup(200000)
    const file = path.join(h.dir, '.pi', 'dcp.json')
    const saved = JSON.stringify({ compactionEngine: selection })
    await mkdir(path.dirname(file))
    await writeFile(file, saved)
    const bridge = new DshBridge(h.api, h.ctx, await loadConfig(h.dir, h.dir))
    try {
      const expected = selection === 'latest' ? '0.4.0-rc.1' : selection
      const policy = selection === 'latest' ? 'latest' : 'pinned'
      assert.ok(bridge.status().includes('DSH ' + expected + ' [' + policy + ']'))
      h.manager.appendMessage(user('prior task '.repeat(1800)))
      h.manager.appendMessage(assistant('answer'))
      const checkpoint = await bridge.prepareNative({
        reason: 'manual', signal: new AbortController().signal, preparation: { tokensBefore: 5000 },
      } as any)
      assert.equal((checkpoint?.details as any)?.dcp.dshVersion, expected)
      assert.equal(readFileSync(file, 'utf8'), saved)
    } finally {
      await bridge.close()
      h.cleanup()
    }
  }
})

const manualEvent = () => ({
  reason: 'manual', signal: new AbortController().signal, preparation: { tokensBefore: 6000 },
}) as any

for (const compactionEngine of ['0.4.0-alpha.1', '0.4.0-rc.1'] as const)
test(compactionEngine + ' quotes the last answer once and persists a self-retaining native checkpoint', async () => {
  for (const quoteBeforeSummary of [false, true]) {
    const h = setup(32000)
    const bridge = new DshBridge(h.api, h.ctx, {
      compactionEngine, audit: false, policy: { headroomTokens: 1024, quoteBeforeSummary, quoteTokens: 300 },
    })
    try {
      assert.match(bridge.status(), /quote=300/)
      h.manager.appendMessage(user('large earlier task '.repeat(900)))
      h.manager.appendMessage(assistant('response to keep'))
      const result = await bridge.prepareNative(manualEvent())
      assert.ok(result)
      assert.equal(result.firstKeptEntryId, null)
      assert.match(result.summary, /<recent-messages>[\s\S]*response to keep[\s\S]*<\/recent-messages>/)
      assert.equal(result.summary.lastIndexOf('<recent-messages>') < result.summary.lastIndexOf('<compacted-summary>'), quoteBeforeSummary)
      const id = h.manager.appendCompaction(result.summary, result.firstKeptEntryId, result.tokensBefore, result.details, true)
      h.reload()
      assert.equal((h.manager.getEntry(id) as any).firstKeptEntryId, id)
      const projected = bridge.replay(h.manager.buildSessionProjection().messages)
      assert.equal(projected.length, 1)
      assert.equal(JSON.stringify(projected).split('response to keep').length, 2)
      assert.doesNotMatch(JSON.stringify(projected), /large earlier task/)
    } finally {
      await bridge.close()
      h.cleanup()
    }
  }
})

for (const compactionEngine of ['0.4.0-alpha.1', '0.4.0-rc.1'] as const)
test(compactionEngine + ' preserves the previous checkpoint while fitting an oversized summary request', async () => {
  for (const native of [true, false]) {
    const h = setup(8000)
    const bridge = h.bridge(compactionEngine)
    try {
      h.manager.appendMessage(user('first '.repeat(1200)))
      h.manager.appendMessage(assistant('first answer'))
      const first = await bridge.prepareNative(manualEvent())
      assert.ok(first)
      if (native) h.manager.appendCompaction(first.summary, first.firstKeptEntryId, first.tokensBefore, first.details, true)
      h.reload()
      h.manager.appendMessage(user('oversized middle '.repeat(5000)))
      h.manager.appendMessage(assistant('most recent answer'))
      const second = await bridge.prepareNative(manualEvent())
      assert.ok(second)
      const request = JSON.stringify(h.calls.at(-1).context.messages)
      assert.match(request, /COMPACTED SUMMARY/)
      assert.match(request, /most recent answer/)
      assert.doesNotMatch(request, /oversized middle/)
      assert.ok((second.details as any).dcp.summaryOmissions > 0)
      assert.equal(h.calls.length, 2)
      assert.ok(h.manager.getEntries().some(e => JSON.stringify(e).includes('oversized middle')))
    } finally {
      await bridge.close()
      h.cleanup()
    }
  }
})

for (const compactionEngine of ['0.4.0-alpha.1', '0.4.0-rc.1'] as const)
test(compactionEngine + ' retries provider size errors with a smaller summary but never retries throttling', async () => {
  for (const mode of ['returned', 'thrown', 'rate limit']) {
    const h = setup(32000)
    const bridge = h.bridge(compactionEngine)
    const requests: string[] = []
    try {
      h.manager.appendMessage(user('big history '.repeat(1200)))
      h.manager.appendMessage(assistant('recent answer'))
      h.ctx.modelRegistry.complete = async (_model: unknown, context: any) => {
        requests.push(JSON.stringify(context.messages))
        if (requests.length > 1) return assistant('smaller summary')
        if (mode === 'thrown') throw new Error('prompt is too long')
        return { ...assistant(''), stopReason: 'error',
          errorMessage: mode === 'returned' ? 'context_length_exceeded' : 'rate limit: too many tokens' }
      }
      if (mode === 'rate limit') {
        await assert.rejects(bridge.prepareNative(manualEvent()))
        assert.equal(requests.length, 1)
        assert.equal(readTransactions(h.manager.getEntries()).length, 0)
        continue
      }
      const result = await bridge.prepareNative(manualEvent())
      assert.ok(result)
      assert.equal(requests.length, 2)
      assert.match(requests[0]!, /big history/)
      assert.doesNotMatch(requests[1]!, /big history/)
      assert.match(requests[1]!, /recent answer/)
      assert.match(result.summary, /smaller summary/)
    } finally {
      await bridge.close()
      h.cleanup()
    }
  }
})

for (const compactionEngine of ['0.4.0-alpha.1', '0.4.0-rc.1'] as const)
test(compactionEngine + ' derives the output cap from the separate summary model window', async () => {
  const h = setup(100000)
  const bridge = new DshBridge(h.api, h.ctx, { compactionEngine, audit: true, policy: {
    summarizationProvider: 'fake', summarizationModel: 'small',
    headroomTokens: 512, maxTokens: 8192, minSummaryTokens: 512,
  } })
  try {
    h.ctx.modelRegistry.find = (_provider: string, id: string) => id === 'small'
      ? { ...h.ctx.model, id, contextWindow: 6000 } : h.ctx.model
    h.manager.appendMessage(user('first '.repeat(800)))
    h.manager.appendMessage(assistant('latest'))
    assert.ok(await bridge.prepareNative(manualEvent()))
    assert.equal(h.calls.length, 1)
    assert.ok(h.calls[0].options.maxTokens >= 512 && h.calls[0].options.maxTokens < 4500)
  } finally {
    await bridge.close()
    h.cleanup()
  }
})

for (const compactionEngine of ['0.4.0-alpha.1', '0.4.0-rc.1'] as const)
test(compactionEngine + ' preserves unread tools and excludes injected context from recent dialogue', async () => {
  const h = setup(32000)
  const bridge = h.bridge(compactionEngine)
  try {
    h.manager.appendMessage(user('early history '.repeat(1000)))
    h.manager.appendMessage(assistant('previous answer'))
    h.manager.appendCustomMessageEntry('test-injection', 'NOT A USER REQUEST', false)
    h.manager.appendMessage(user('read the file'))
    const tool = h.manager.appendMessage({ ...assistant(''), content: [
      { type: 'toolCall', id: 'pending', name: 'read', arguments: {} },
    ] })
    h.manager.appendMessage({ role: 'toolResult', toolName: 'read', toolCallId: 'pending',
      content: [{ type: 'text', text: 'unread tool result' }], isError: false, timestamp: Date.now() })
    const draft = await bridge.prepareNative(manualEvent())
    assert.ok(draft)
    assert.equal(draft.firstKeptEntryId, tool)
    assert.match(JSON.stringify(h.calls[0].context), /NOT A USER REQUEST/)
    assert.doesNotMatch(draft.summary, /NOT A USER REQUEST|unread tool result/)
    assert.match(draft.summary, /read the file/)
    h.manager.appendCompaction(draft.summary, draft.firstKeptEntryId, draft.tokensBefore, draft.details, true)
    h.reload()
    assert.deepEqual(h.manager.buildSessionProjection().messages.map(m => m.role),
      ['compactionSummary', 'assistant', 'toolResult'])
  } finally {
    await bridge.close()
    h.cleanup()
  }
})

test('0.4 RC1 fits only implicit summary floors and refreshes the policy on a Pi route change', async () => {
  const h = setup(12000)
  const policy = {
    maxTokens: 2048, headroomTokens: 512,
    modelPolicies: [{ provider: 'fake', model: 'fake', quoteTokens: 99 }],
  }
  const original = structuredClone(policy)
  const bridge = new DshBridge(h.api, h.ctx, { policy, audit: true })
  try {
    assert.match(bridge.status(), /threshold=10800 quote=99 headroom=512 minSummary=900/)
    await bridge.context([user('small input')])
    h.ctx.model = { ...h.ctx.model, id: 'large', contextWindow: 262144 }
    assert.match(bridge.status(), /threshold=235929 .*minSummary=2048/)
    await bridge.context([user('small input')])
    h.ctx.model = { ...h.ctx.model, id: 'fake', contextWindow: 12000 }
    const messages = [user('x'.repeat(50000)), assistant('answer'), user('next')]
    await bridge.context(messages)
    assert.equal(h.calls.length, 1)
    assert.deepEqual(policy, original)
  } finally {
    await bridge.close()
    h.cleanup()
  }
})

test('0.4 RC1 distinguishes default and explicit budgets, including exact model overrides', async () => {
  const h = setup(32000)
  const defaults = new DshBridge(h.api, h.ctx)
  const explicit = new DshBridge(h.api, h.ctx, { audit: true, policy: {
    headroomTokens: 512, maxTokens: 4096,
    modelPolicies: [{ provider: 'fake', model: 'fake', minSummaryTokens: 3000 }],
  } })
  try {
    assert.match(defaults.status(), /threshold=28800 .*headroom=3200 minSummary=2400/)
    await defaults.context([user('small input')])
    assert.match(explicit.status(), /policy unavailable: .*minSummaryTokens/)
    const notices: string[] = []
    h.ctx.ui.notify = (message: string) => notices.push(message)
    const input = [user('small input')]
    assert.deepEqual(await explicit.context(input), input)
    assert.deepEqual(await explicit.context(input), input)
    assert.equal(notices.filter(text => text.includes('minSummaryTokens')).length, 1)
    h.ctx.model.contextWindow = 262144
    assert.match(defaults.status(), /threshold=229376 .*headroom=32768 minSummary=16384/)
    assert.match(explicit.status(), /minSummary=3000/)
    assert.equal(h.calls.length, 0)
  } finally {
    await defaults.close()
    await explicit.close()
    h.cleanup()
  }
})

test('only 0.4 RC1 summaries on the same model inherit a supported active thinking level', async () => {
  for (const mode of ['same', 'off', 'unsupported', 'other', 'alpha', 'plain']) {
    const h = setup(64000)
    h.ctx.model.reasoning = mode !== 'plain'
    h.ctx.model.thinkingLevelMap = mode === 'unsupported' ? { high: null } : {}
    h.ctx.thinkingLevel = mode === 'off' ? 'off' : 'high'
    h.ctx.modelRegistry.find = (_provider: string, id: string) => ({ ...h.ctx.model, id })
    const levels: string[] = []
    h.ctx.modelRegistry.streamSimple = (model: any, context: any, options: any) => ({
      result: () => {
        levels.push(options.reasoning)
        return h.ctx.modelRegistry.complete(model, context, options)
      },
    })
    const bridge = new DshBridge(h.api, h.ctx, {
      compactionEngine: mode === 'alpha' ? '0.4.0-alpha.1' : 'latest',
      policy: mode === 'other' ? { summarizationProvider: 'fake', summarizationModel: 'separate' } : {},
      audit: true,
    })
    try {
      h.manager.appendMessage(user('question '.repeat(1500)))
      h.manager.appendMessage(assistant('answer'))
      await bridge.prepareNative(manualEvent())
      assert.equal(h.calls.length, 1, mode)
      assert.deepEqual(levels, mode === 'same' ? ['high'] : [], mode)
      assert.equal(h.calls[0].options.reasoning, mode === 'same' ? 'high' : undefined, mode)
    } finally {
      await bridge.close()
      h.cleanup()
    }
  }
})
