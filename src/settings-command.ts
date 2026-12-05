import type { ExtensionCommandContext } from '@earendil-works/pi-coding-agent'
import { truncateToWidth } from '@earendil-works/pi-tui/dist/utils.js'
import {
  loadCompactionConfig, readCompactionSettings, readSummaryPromptDraft, saveCompactionSettings,
  type CompactionSettings, type CustomSummaryPrompt, type SettingScope, type SummaryPrompt,
} from './config.ts'
import { engineInfo, engineVersions, type EngineSelection } from './dsh/engines.ts'

type Choice =
  | { kind: 'scope'; value: SettingScope }
  | { kind: 'prompt'; value: SummaryPrompt['mode'] | undefined }
  | { kind: 'edit-prompt' }
  | { kind: 'engine'; value: EngineSelection | undefined }
  | { kind: 'close' }

interface Row {
  label: string
  choice?: Choice
}

const editPromptLabel = 'Edit custom summary prompt'
const check = (selected: boolean) => selected ? '[✓]' : '[ ]'
const rowKey = (choice: Choice) => JSON.stringify(choice)

async function promptForScope(scope: SettingScope, cwd: string, current: CompactionSettings, scoped: CompactionSettings) {
  if (scoped.summaryPrompt && scoped.summaryPrompt.mode !== 'native') return scoped.summaryPrompt
  const draft = await readSummaryPromptDraft(cwd, scope)
  if (draft) return draft
  if (scope === 'workspace' && !scoped.summaryPrompt && current.summaryPrompt?.mode !== 'native')
    return current.summaryPrompt
}

function settingsRows(
  current: CompactionSettings,
  scoped: CompactionSettings,
  scope: SettingScope,
  saved: boolean,
  previous?: CustomSummaryPrompt,
): Row[] {
  const mode = current.summaryPrompt?.mode ?? 'native'
  const global = scope === 'global'
  const scopedMode = scoped.summaryPrompt?.mode ?? (global ? 'native' : undefined)
  const scopedEngine = scoped.compactionEngine ?? (global ? 'latest' : undefined)
  const rows: Row[] = [
    { label: saved ? 'Effective configuration after closing' : 'Effective configuration' },
    { label: `  Compact engine: (DSH)${engineInfo(current.compactionEngine).version}${!current.compactionEngine || current.compactionEngine === 'latest' ? ' (latest)' : ' (pinned)'}` },
    { label: mode === 'native' ? '  Prompt: dsh native' : `  Prompt modified: ${mode}` },
  ]
  if (current.summaryPrompt && current.summaryPrompt.mode !== 'native') {
    const preview = current.summaryPrompt.text.split(/\r?\n/, 1)[0]!
      .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim()
    const letters = Array.from(preview)
    rows.push({ label: `  Prompt: ${letters.slice(0, 42).join('')}${letters.length > 42 || /\r?\n/.test(current.summaryPrompt.text) ? '…' : ''}` })
  }
  rows.push({ label: '' }, { label: 'Save settings for' })
  for (const value of ['workspace', 'global'] as const)
    rows.push({ label: `  ${check(scope === value)} ${value === 'workspace' ? 'Workspace' : 'Global'}`, choice: { kind: 'scope', value } })
  rows.push({ label: '' }, { label: 'Custom summary prompt' })
  rows.push({
    label: previous ? `  ${editPromptLabel}` : `  ${editPromptLabel} (external)`,
    choice: { kind: 'edit-prompt' },
  })
  if (!global)
    rows.push({ label: `  ${check(scopedMode === undefined)} Inherit global`, choice: { kind: 'prompt', value: undefined } })
  for (const value of ['native', 'override', 'append'] as const)
    rows.push({ label: `  ${check(scopedMode === value)} ${value === 'native' ? 'dsh native' : value}`, choice: { kind: 'prompt', value } })
  rows.push({ label: '' }, { label: 'DSH compression engine' })
  if (!global)
    rows.push({ label: `  ${check(scopedEngine === undefined)} Inherit global`, choice: { kind: 'engine', value: undefined } })
  for (const value of ['latest', ...engineVersions] as const)
    rows.push({ label: `  ${check(scopedEngine === value)} ${value}`, choice: { kind: 'engine', value } })
  rows.push({ label: '' }, { label: '  Close', choice: { kind: 'close' } })
  return rows
}

async function pickSetting(ctx: ExtensionCommandContext, rows: Row[], focus?: Choice) {
  const choices = rows.filter((row): row is Row & { choice: Choice } => row.choice !== undefined)
  const title = rows.slice(0, rows.findIndex(row => row.label === '')).map(row => row.label).join('\n')
  if (ctx.mode !== 'tui') {
    const labels = choices.map(({ choice, label }) => {
      const group = { scope: 'Save settings for', prompt: 'Custom summary prompt', 'edit-prompt': '', engine: 'Engine', close: '' }[choice.kind]
      return group ? `${group}  ${label.trim()}` : label.trim()
    })
    const answer = await ctx.ui.select(title, labels)
    return choices[labels.indexOf(answer ?? '')]?.choice
  }
  return ctx.ui.custom<Choice | undefined>((tui, theme, keys, done) => {
    let index = focus ? Math.max(0, choices.findIndex(row => rowKey(row.choice) === rowKey(focus))) : 0
    const headerEnd = rows.findIndex(row => row.label === '')
    let offset = 0
    return {
      invalidate() {},
      render(width) {
        const selected = choices[index]
        const framed = width >= 3 && tui.terminal.rows >= 5
        const inset = framed ? 2 : 0
        const columns = width - inset
        const height = Math.max(1, tui.terminal.rows - 2 - inset)
        const headerSize = height >= headerEnd + 4 ? headerEnd : Number(height >= 3)
        const header = rows.slice(0, headerSize)
        const body = headerSize === headerEnd
          ? rows.slice(headerSize)
          : rows.slice(headerSize).filter(row => row.label)
        const footer = height >= 3
        const available = height - header.length - Number(footer)
        const selectedRow = body.indexOf(selected)
        const previous = body[selectedRow - 1]
        const groupHeading = available > 1 && previous?.label && !previous.choice
        const firstVisible = index === 0 ? 0 : selectedRow - Number(Boolean(groupHeading))
        // Include the heading when returning to the first option of a group.
        offset = Math.max(0, Math.min(offset, body.length - available, firstVisible))
        offset = Math.max(offset, selectedRow - available + 1)
        const end = Math.min(body.length, offset + available)
        const more = offset > 0 || end < body.length
        const hint = more
          ? `${offset + 1}–${end} of ${body.length} · Enter to choose · Esc to close`
          : 'Enter to choose · Esc to close'
        const lines = [
          ...[...header, ...body.slice(offset, end)].map(row => {
            const line = truncateToWidth(row.label, columns, '…', framed)
            if (row === selected) return theme.inverse(line)
            return row.choice || !row.label ? line : theme.bold(line)
          }),
          ...(footer ? [theme.fg('dim', truncateToWidth(hint, columns, '…', framed))] : []),
        ]
        if (!framed) return lines
        const rule = '─'.repeat(columns)
        const edge = theme.fg('border', '│')
        return [
          theme.fg('border', `┌${rule}┐`),
          ...lines.map(line => `${edge}${line}${edge}`),
          theme.fg('border', `└${rule}┘`),
        ]
      },
      handleInput(data) {
        if (keys.matches(data, 'tui.select.cancel')) return done(undefined)
        if (keys.matches(data, 'tui.select.confirm')) return done(choices[index]?.choice)
        if (keys.matches(data, 'tui.select.up')) index = (index + choices.length - 1) % choices.length
        else if (keys.matches(data, 'tui.select.down')) index = (index + 1) % choices.length
        else return
        tui.requestRender()
      },
    }
  }, { overlay: true, overlayOptions: { margin: 1 } })
}

export async function configureCompaction(args: string, ctx: ExtensionCommandContext, idle: () => boolean) {
  const option = args.trim()
  if (option && option !== 'prompt' && option !== 'engine') {
    ctx.ui.notify('Usage: /dcp-setting [prompt|engine]', 'warning')
    return
  }
  if (!ctx.hasUI || !idle()) {
    ctx.ui.notify('dcp: open settings in an interactive, idle Pi session', 'warning')
    return
  }
  let scope: SettingScope = 'workspace'
  let focus: Choice | undefined = option === 'prompt' ? { kind: 'edit-prompt' }
    : option === 'engine' ? { kind: 'engine', value: undefined } : undefined
  let saved = false
  try {
    while (idle()) {
      const scoped = await readCompactionSettings(ctx.cwd, scope)
      const current = await loadCompactionConfig(ctx.cwd)
      const previous = await promptForScope(scope, ctx.cwd, current, scoped)
      const choice = await pickSetting(ctx, settingsRows(current, scoped, scope, saved, previous), focus)
      if (!choice || choice.kind === 'close') break
      focus = choice
      if (choice.kind === 'scope') {
        scope = choice.value
        continue
      }
      let changes: CompactionSettings
      if (choice.kind === 'engine') changes = { compactionEngine: choice.value }
      else if (choice.kind === 'prompt' && !choice.value) changes = { summaryPrompt: undefined }
      else if (choice.kind === 'prompt' && choice.value === 'native') changes = { summaryPrompt: { mode: 'native' } }
      else {
        const mode = choice.kind === 'edit-prompt' ? previous?.mode ?? 'override' : choice.value
        if (mode !== 'override' && mode !== 'append') continue
        const text = choice.kind === 'edit-prompt' || !previous
          ? await ctx.ui.editor(editPromptLabel, previous?.text)
          : previous.text
        if (text === undefined) continue
        if (!text.trim()) {
          ctx.ui.notify('dcp: a custom summary prompt needs text', 'warning')
          continue
        }
        changes = { summaryPrompt: { mode, text } }
      }
      if (!idle()) {
        ctx.ui.notify('dcp: the session changed while settings were open', 'warning')
        break
      }
      await saveCompactionSettings(ctx.cwd, scope, changes)
      saved = true
    }
    if (saved) {
      if (idle()) await ctx.reload()
      else ctx.ui.notify('dcp: settings saved. Use /reload while Pi is idle to apply them.', 'info')
    }
  } catch (error) {
    ctx.ui.notify(`dcp: could not apply settings: ${String(error)}`, 'error')
    if (saved && idle())
      ctx.ui.notify('dcp: earlier changes were saved. Use /reload to apply them.', 'info')
  }
}
