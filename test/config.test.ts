import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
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
      registerTool() {},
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
      { policy: { retainTail: true, retainRatio: 0.9, thresholdRatio: 0.5 } },
      { policy: { summarizationProvider: 'only-provider' } },
      { policy: { misspelled: 1 } },
      { audit: 'yes' },
      { summaryPrompt: null },
      { summaryPrompt: { mode: 'replace', text: 'text' } },
      { summaryPrompt: { mode: 'native', text: ' ' } },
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
      summaryPrompt: { mode: 'native', text: 'Inactive workspace text' }, policy: { retainTokens: 123 },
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
      registerTool() {},
      registerCommand: (name: string, command: unknown) => commands.set(name, command),
      on: (name: string, handler: unknown) => events.set(name, handler),
    } as any)
    const choices: (string | undefined)[] = []
    const frames: string[] = []
    let prompt: string | undefined = 'A factual summary'
    const editorInputs: (string | undefined)[] = []
    let idle = true
    let reloads = 0
    let terminalRows = 32
    let checkScrollReturn = false
    let scrollReturnChecked = false
    const ctx = {
      cwd: dir, mode: 'tui', hasUI: true, isIdle: () => idle,
      sessionManager: { getBranch: () => [] },
      ui: {
        notify() {},
        custom: async (factory: any) => {
          let result: unknown
          const panel = factory(
            { requestRender() {}, terminal: { get rows() { return terminalRows } } },
            { bold: (line: string) => line, inverse: (line: string) => 'FOCUS ' + line, fg: (_color: string, line: string) => line },
            { matches: (data: string, key: string) => data === key },
            (value: unknown) => { result = value },
          )
          const render = () => {
            const window = panel.render(100) as string[]
            assert.ok(window.length <= terminalRows - 2)
            assert.match(window[0]!, /^┌─{98}┐$/)
            assert.match(window.at(-1)!, /^└─{98}┘$/)
            const rows = window.slice(1, -1).map(line => {
              assert.match(line, /^│.*│$/)
              return line.slice(1, -1).trimEnd()
            })
            assert.equal(rows.filter(row => row.startsWith('FOCUS ')).length, 1)
            return rows
          }
          frames.push(render().join('\n'))
          if (checkScrollReturn) {
            const initial = render()
            assert.ok(initial.includes('Effective configuration'))
            assert.ok(initial.includes('Save settings for'))
            panel.handleInput('tui.select.up')
            assert.ok(render().some(row => row.startsWith('FOCUS ') && row.endsWith('Close')))
            panel.handleInput('tui.select.down')
            assert.deepEqual(render(), initial)
            for (let i = 0; i < 7; i++) panel.handleInput('tui.select.down')
            assert.notDeepEqual(render(), initial)
            for (let i = 0; i < 7; i++) panel.handleInput('tui.select.up')
            assert.deepEqual(render(), initial)
            scrollReturnChecked = true
          }
          const choice = choices.shift()
          if (choice === undefined) panel.handleInput('tui.select.cancel')
          else {
            const [section, label] = choice.includes(' / ') ? choice.split(' / ') : ['', choice]
            for (let i = 0; i < 16; i++) {
              const rows = render()
              const focused = rows.findIndex(row => row.startsWith('FOCUS '))
              const text = rows[focused]!.replace(/^FOCUS\s+(?:\[[✓ ]\] )?/, '')
              if (text === label && (!section || rows.lastIndexOf(section, focused) > rows.lastIndexOf('', focused))) {
                panel.handleInput('tui.select.confirm')
                return result
              }
              panel.handleInput('tui.select.down')
            }
            assert.fail('Menu option not found: ' + choice)
          }
          return result
        },
        editor: async (title: string, prefill: string | undefined) => {
          assert.equal(title, 'Edit custom summary prompt')
          editorInputs.push(prefill)
          return prompt
        },
      },
      reload: async () => { reloads++ },
    }
    await events.get('session_start')({}, ctx)
    const run = commands.get('dcp-setting').handler
    choices.push('Global', 'Edit custom summary prompt (external)', 'override', '0.2.3-alpha.4', 'Close')
    await run('', ctx)
    assert.equal(reloads, 1)
    assert.match(frames[0]!, /^Effective configuration\n  Compact engine: \(DSH\)0\.4\.0-rc\.1 \(latest\)\n  Prompt: dsh native/)
    assert.ok(frames[0]!.includes('Custom summary prompt'))
    assert.ok(frames[0]!.indexOf('Save settings for') < frames[0]!.indexOf('Custom summary prompt'))
    assert.match(frames[0]!, /\[✓\] Workspace/)
    const globalFrame = frames.find(frame => frame.includes('[✓] Global'))!
    assert.doesNotMatch(globalFrame, /Use default|Inherit global/)
    assert.match(globalFrame, /\[✓\] dsh native/)
    assert.match(globalFrame, /\[✓\] latest/)
    assert.ok(frames.some(frame => frame.includes('[✓] Global') && frame.includes('[✓] override')
      && frame.includes('Prompt modified: override') && frame.includes('Prompt: A factual summary')))
    assert.equal((await loadConfig(dir, agentDir)).compactionEngine, '0.2.3-alpha.4')
    assert.deepEqual((await loadConfig(dir, agentDir)).summaryPrompt, { mode: 'override', text: prompt })
    const workspacePrompt = 'Preserve exact decisions\n\nRecord their scope.\n'
    prompt = workspacePrompt
    choices.push('0.2.3-alpha.2', 'append', 'Edit custom summary prompt', 'Close')
    await run('engine', ctx)
    assert.deepEqual(await loadConfig(dir, agentDir), {
      audit: true, policy: { retainTokens: 123 },
      compactionEngine: '0.2.3-alpha.2',
      summaryPrompt: { mode: 'append', text: prompt },
    })
    assert.deepEqual(editorInputs, [undefined, 'A factual summary'])
    assert.ok(frames.some(frame => frame.includes('Prompt modified: append')))
    terminalRows = 11
    checkScrollReturn = true
    await run('', ctx)
    assert.equal(scrollReturnChecked, true)
    checkScrollReturn = false
    terminalRows = 32
    choices.push('DSH compression engine / Inherit global', 'dsh native', 'Close')
    await run('prompt', ctx)
    assert.equal((await loadConfig(dir, agentDir)).compactionEngine, '0.2.3-alpha.4')
    assert.deepEqual((await loadConfig(dir, agentDir)).summaryPrompt, { mode: 'native' })
    const readPrompt = (file: string) => JSON.parse(readFileSync(file, 'utf8')).summaryPrompt
    const workspaceFile = path.join(dir, '.pi/dcp.json')
    const globalFile = path.join(agentDir, 'dcp.json')
    assert.deepEqual(readPrompt(workspaceFile), { mode: 'native', text: workspacePrompt })
    assert.equal(reloads, 3)
    assert.deepEqual(choices, [])
    terminalRows = 11
    choices.push('0.2.3-alpha.2', 'Close')
    await run('', ctx)
    assert.match(frames.at(-1)!, /of \d+ · Enter to choose/)
    assert.equal((await loadConfig(dir, agentDir)).compactionEngine, '0.2.3-alpha.2')
    assert.equal(reloads, 4)
    prompt = workspacePrompt + 'Edited while inactive.'
    choices.push('Edit custom summary prompt', 'Close')
    await run('prompt', ctx)
    assert.deepEqual((await loadConfig(dir, agentDir)).summaryPrompt, { mode: 'native' })
    assert.equal(editorInputs.at(-1), workspacePrompt)
    assert.deepEqual(readPrompt(workspaceFile), { mode: 'native', text: prompt })
    assert.equal(reloads, 5)
    choices.push('append', 'Close')
    await run('prompt', ctx)
    assert.deepEqual((await loadConfig(dir, agentDir)).summaryPrompt, { mode: 'append', text: prompt })
    choices.push('Custom summary prompt / Inherit global', 'Close')
    terminalRows = 32
    await run('prompt', ctx)
    assert.deepEqual(readPrompt(workspaceFile), { text: prompt })
    assert.deepEqual((await loadConfig(dir, agentDir)).summaryPrompt, { mode: 'override', text: 'A factual summary' })
    choices.push('Global', 'dsh native', 'Close')
    await run('', ctx)
    assert.deepEqual((await loadConfig(dir, agentDir)).summaryPrompt, { mode: 'native' })
    assert.deepEqual(readPrompt(globalFile), { mode: 'native', text: 'A factual summary' })
    choices.push('Global', 'override', 'Close')
    await run('', ctx)
    assert.deepEqual((await loadConfig(dir, agentDir)).summaryPrompt, { mode: 'override', text: 'A factual summary' })
    choices.push('append', 'Close')
    await run('prompt', ctx)
    assert.deepEqual((await loadConfig(dir, agentDir)).summaryPrompt, { mode: 'append', text: prompt })
    idle = false
    await run('engine', ctx)
    assert.equal(reloads, 10)
    idle = true
    for (const [choice, other, policy] of [
      ['0.4.0-rc.1', 'latest', 'pinned'],
      ['latest', '0.4.0-rc.1', 'latest'],
    ] as const) {
      choices.push(choice, 'Close')
      await run('engine', ctx)
      assert.equal(JSON.parse(readFileSync(workspaceFile, 'utf8')).compactionEngine, choice)
      assert.equal((await loadConfig(dir, agentDir)).compactionEngine, choice)
      const menu = frames.at(-1)!
      assert.ok(menu.includes('Compact engine: (DSH)0.4.0-rc.1 (' + policy + ')'), menu)
      assert.ok(menu.includes('[✓] ' + choice), menu)
      assert.ok(menu.includes('[ ] ' + other), menu)
      assert.equal(JSON.parse(readFileSync(globalFile, 'utf8')).compactionEngine, '0.2.3-alpha.4')
    }
  } finally {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR
    else process.env.PI_CODING_AGENT_DIR = previous
    rmSync(dir, { recursive: true, force: true })
  }
})

test('engine pins preserve inactive settings and validate the effective policy before writing', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dcp-policy-'))
  const previous = process.env.PI_CODING_AGENT_DIR
  const { saveCompactionSettings } = await import('../src/config.ts')
  try {
    process.env.PI_CODING_AGENT_DIR = dir
    mkdirSync(path.join(dir, '.pi'))
    const file = path.join(dir, '.pi/dcp.json')
    const policy = { compactionRetries: 0, quoteTokens: 1024, maxSummaryOmissions: 1,
      modelPolicies: [{ provider: 'fake', model: 'small', quoteTokens: 300, compactionRetries: 1 }] }
    writeFileSync(file, JSON.stringify({ policy }))
    for (const compactionEngine of ['0.3.0-rc.1', '0.4.0-alpha.1', '0.4.0-rc.1', 'latest'] as const) {
      await saveCompactionSettings(dir, 'workspace', { compactionEngine })
      assert.deepEqual((await loadConfig(dir)).policy, policy)
      assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).policy, policy)
    }
    const before = JSON.stringify({ compactionEngine: '0.3.0-rc.1', policy: { quoteTokens: -1 } })
    writeFileSync(file, before)
    await assert.rejects(saveCompactionSettings(dir, 'workspace', { compactionEngine: 'latest' }), /quoteTokens/)
    assert.equal(readFileSync(file, 'utf8'), before)
  } finally {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR
    else process.env.PI_CODING_AGENT_DIR = previous
    rmSync(dir, { recursive: true, force: true })
  }
})
