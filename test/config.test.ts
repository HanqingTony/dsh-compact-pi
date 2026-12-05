import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { loadConfig } from '../src/config.ts'
import dcp from '../src/index.ts'

test('summary model command saves and resets the project default without losing legacy settings', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dcp-summary-model-'))
  try {
    mkdirSync(path.join(dir, '.pi'))
    const modelPolicies = [{ provider: 'other', model: 'chat', summarizationProvider: 'other', summarizationModel: 'summary' }]
    const summaryPrompt = { mode: 'append', text: 'Keep task-specific corrections scoped.' }
    writeFileSync(path.join(dir, '.pi/zcp.json'), JSON.stringify({
      audit: false,
      policy: { retainTokens: 123, modelPolicies },
      summaryPrompt,
    }))
    const commands = new Map<string, any>()
    const events = new Map<string, any>()
    dcp({
      registerMarkdownTransformer() {},
      registerCommand: (name: string, command: unknown) => commands.set(name, command),
      on: (name: string, handler: unknown) => events.set(name, handler),
    } as any)
    const notices: string[] = []
    let choice: string | undefined
    let reloads = 0
    const ctx = {
      cwd: dir,
      hasUI: true,
      isIdle: () => true,
      sessionManager: { getBranch: () => [] },
      model: { provider: 'chat', id: 'main' },
      modelRegistry: { getAvailable: () => [{ provider: 'local', id: 'summary/v1' }] },
      ui: {
        notify: (message: string) => notices.push(message),
        select: async (_title: string, options: string[]) => {
          assert.ok(options.includes('local/summary/v1'))
          return choice
        },
      },
      reload: async () => {
        reloads++
        await events.get('session_shutdown')()
        await events.get('session_start')({}, ctx)
      },
    }
    await events.get('session_start')({}, ctx)
    const select = commands.get('dcp-summary-model').handler
    await select('', ctx)
    assert.equal(reloads, 0)
    choice = 'local/summary/v1'
    await select('', ctx)
    await commands.get('dcp-status').handler('', ctx)
    assert.match(notices.at(-1)!, /Summary model default: local\/summary\/v1/)
    assert.match(notices.at(-1)!, /Summary prompt: append/)
    assert.equal(ctx.model.id, 'main')
    assert.equal((await loadConfig(dir)).policy.summarizationModel, 'summary/v1')
    await select('reset', ctx)
    assert.equal(reloads, 2)
    assert.deepEqual(await loadConfig(dir), {
      audit: false,
      policy: { retainTokens: 123, modelPolicies },
      summaryPrompt,
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('configuration validates upstream policy fields and exact model overrides', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dcp-config-'))
  try {
    assert.deepEqual(await loadConfig(dir), { policy: {}, audit: true })
    mkdirSync(path.join(dir, '.pi'))
    writeFileSync(
      path.join(dir, '.pi/zcp.json'),
      JSON.stringify({ audit: true, policy: { retainTokens: 99 } }),
    )
    assert.equal((await loadConfig(dir)).policy.retainTokens, 99)
    const file = path.join(dir, '.pi/dcp.json')
    writeFileSync(
      file,
      JSON.stringify({
        audit: false,
        policy: {
          retainTokens: 100,
          modelPolicies: [
            { provider: 'local', model: 'small', thresholdRatio: 0.7 },
          ],
        },
      }),
    )
    assert.equal((await loadConfig(dir)).audit, false)
    for (const invalid of [
      { unknown: true },
      { policy: { retainRatio: 0.9, thresholdRatio: 0.5 } },
      { policy: { summarizationProvider: 'only-provider' } },
      { policy: { misspelled: 1 } },
      { audit: 'yes' },
      { summaryPrompt: null },
      { summaryPrompt: { mode: 'replace', text: 'text' } },
      { summaryPrompt: { mode: 'native', text: 'unused' } },
      { summaryPrompt: { mode: 'override' } },
      { summaryPrompt: { mode: 'append', text: ' \n ' } },
      { summaryPrompt: { mode: 'append', text: 'text', typo: true } },
    ]) {
      writeFileSync(file, JSON.stringify(invalid))
      await assert.rejects(loadConfig(dir))
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the user summary prompt is a fallback and the project can restore native mode', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dcp-user-prompt-'))
  try {
    const agentDir = path.join(dir, 'agent')
    mkdirSync(agentDir)
    const summaryPrompt = { mode: 'override', text: 'Preserve facts and record the scope of decisions.' }
    writeFileSync(path.join(agentDir, 'dcp.json'), JSON.stringify({
      summaryPrompt, audit: false, policy: { retainTokens: 42 },
    }))
    assert.deepEqual(await loadConfig(dir, agentDir), { summaryPrompt, audit: true, policy: {} })
    assert.deepEqual(await loadConfig(dir), { audit: true, policy: {} })
    mkdirSync(path.join(dir, '.pi'))
    writeFileSync(path.join(dir, '.pi/dcp.json'), JSON.stringify({
      summaryPrompt: { mode: 'native' }, policy: { retainTokens: 123 },
    }))
    assert.deepEqual(await loadConfig(dir, agentDir), {
      summaryPrompt: { mode: 'native' }, audit: true, policy: { retainTokens: 123 },
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('dcp-setting saves prompt and engine independently at either scope', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dcp-setting-'))
  const previous = process.env.PI_CODING_AGENT_DIR
  const agentDir = path.join(dir, 'agent')
  process.env.PI_CODING_AGENT_DIR = agentDir
  try {
    mkdirSync(path.join(dir, '.pi'))
    writeFileSync(path.join(dir, '.pi/dcp.json'), '{"policy":{"retainTokens":123}}')
    const commands = new Map<string, any>()
    const events = new Map<string, any>()
    dcp({
      registerMarkdownTransformer() {},
      registerCommand: (name: string, command: unknown) => commands.set(name, command),
      on: (name: string, handler: unknown) => events.set(name, handler),
    } as any)
    const choices: (string | undefined)[] = []
    let prompt = 'A factual summary'
    let idle = true
    let reloads = 0
    const ctx = {
      cwd: dir, hasUI: true, isIdle: () => idle,
      sessionManager: { getBranch: () => [] },
      ui: {
        notify() {},
        select: async (_title: string, options: string[]) => {
          const choice = choices.shift()
          if (choice) assert.ok(options.includes(choice))
          return choice
        },
        editor: async () => prompt,
      },
      reload: async () => { reloads++ },
    }
    await events.get('session_start')({}, ctx)
    const run = commands.get('dcp-setting').handler
    choices.push('prompt', 'global', 'override')
    await run('', ctx)
    choices.push('workspace', '0.2.3-alpha.2')
    await run('engine', ctx)
    assert.deepEqual(await loadConfig(dir, agentDir), {
      audit: true, policy: { retainTokens: 123 },
      compactionEngine: '0.2.3-alpha.2',
      summaryPrompt: { mode: 'override', text: prompt },
    })
    choices.push('global', '0.2.3-alpha.4')
    await run('engine', ctx)
    assert.equal((await loadConfig(dir, agentDir)).compactionEngine, '0.2.3-alpha.2')
    prompt = 'Preserve exact decisions'
    choices.push('workspace', 'append')
    await run('prompt', ctx)
    assert.deepEqual((await loadConfig(dir, agentDir)).summaryPrompt, { mode: 'append', text: prompt })
    choices.push('workspace', 'inherit global')
    await run('engine', ctx)
    assert.equal((await loadConfig(dir, agentDir)).compactionEngine, '0.2.3-alpha.4')
    choices.push('workspace', 'native')
    await run('prompt', ctx)
    assert.deepEqual((await loadConfig(dir, agentDir)).summaryPrompt, { mode: 'native' })
    choices.push('workspace', undefined)
    await run('prompt', ctx)
    assert.equal(reloads, 6)
    idle = false
    await run('engine', ctx)
    assert.equal(reloads, 6)
  } finally {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR
    else process.env.PI_CODING_AGENT_DIR = previous
    rmSync(dir, { recursive: true, force: true })
  }
})
