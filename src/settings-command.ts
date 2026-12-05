import type { ExtensionCommandContext } from '@earendil-works/pi-coding-agent'
import {
  loadCompactionConfig, readCompactionSettings, saveCompactionSettings,
  type CompactionSettings, type SettingScope,
} from './config.ts'
import { engineInfo, engineVersions, isEngineSelection } from './dsh/engines.ts'

export async function configureCompaction(
  args: string,
  ctx: ExtensionCommandContext,
  idle: () => boolean,
) {
  const option = args.trim()
  if (option && option !== 'prompt' && option !== 'engine') {
    ctx.ui.notify('Usage: /dcp-setting [prompt|engine]', 'warning')
    return
  }
  if (!ctx.hasUI || !idle()) {
    ctx.ui.notify('dcp: open settings in an interactive, idle Pi session', 'warning')
    return
  }
  const action = option || await ctx.ui.select('DCP settings', ['prompt', 'engine'])
  if (!action) return
  const scope = await ctx.ui.select('Save settings for', ['workspace', 'global']) as SettingScope | undefined
  if (!scope) return
  try {
    const scoped = await readCompactionSettings(ctx.cwd, scope)
    const current = await loadCompactionConfig(ctx.cwd)
    const inherit = scope === 'global' ? 'clear (use default)' : 'inherit global'
    let changes: CompactionSettings
    if (action === 'prompt') {
      const mode = await ctx.ui.select(
        `Summary prompt (effective: ${current.summaryPrompt?.mode ?? 'native'})`,
        ['native', 'override', 'append', inherit],
      )
      if (mode === undefined) return
      if (mode === inherit) changes = { summaryPrompt: undefined }
      else if (mode === 'native') changes = { summaryPrompt: { mode } }
      else if (mode === 'override' || mode === 'append') {
        const previous = scoped.summaryPrompt ?? current.summaryPrompt
        const text = await ctx.ui.editor('Summary prompt', previous?.mode === 'native' ? undefined : previous?.text)
        if (text === undefined) return
        if (!text.trim()) {
          ctx.ui.notify('dcp: a custom summary prompt needs text', 'warning')
          return
        }
        changes = { summaryPrompt: { mode, text } }
      } else return
    } else {
      const selection = await ctx.ui.select(
        `DSH compression engine (effective: ${engineInfo(current.compactionEngine).version})`,
        ['latest', ...engineVersions, inherit],
      )
      if (selection === inherit) changes = { compactionEngine: undefined }
      else if (isEngineSelection(selection)) changes = { compactionEngine: selection }
      else return
    }
    if (!idle()) {
      ctx.ui.notify('dcp: the session changed while settings were open', 'warning')
      return
    }
    await saveCompactionSettings(ctx.cwd, scope, changes)
    ctx.ui.notify(`dcp: saved ${scope} settings`, 'info')
    if (idle()) await ctx.reload()
  } catch (error) {
    ctx.ui.notify(`dcp: could not apply settings: ${String(error)}`, 'error')
  }
}
