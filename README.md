# dsh-compact-pi (DCP)

[简体中文](README.zh-CN.md)

DCP brings DeepSeek Harness (DSH) context compaction to Pi and lets you move sessions between the two.

## Install

```bash
pi install npm:dsh-compact-pi@latest
```

Run `/reload` in Pi, then `/dcp-status` to check the active plugin and settings. See the [Pi package catalog](https://pi.dev/packages/dsh-compact-pi) and [usage guide](docs/help.md) for prerequisites and other installation options.

## What it does

- **Runs DSH compaction in a real Cordis host.** The unmodified upstream plugins run with Cordis dependency injection and lifecycle hooks. DSH handles automatic and manual compaction, token accounting, tool-result pruning, image offloading, and overflow recovery. Pi keeps ownership of its session files and branches. [Compatibility](docs/compatibility.md) · [Upstream source workflow](docs/upstream-update.md)
- **Moves sessions between Pi and DSH.** Guided migration asks you to choose a session and confirm the destination before writing. Pi exports include the active compacted context for DSH and archive the original Pi entries, so importing an unchanged export restores the branch tree and metadata. [Migration guide](docs/help.md#move-a-session-between-pi-and-dsh)
- **Lets you replace the compaction prompt without changing its input context.** Choose `native`, `override`, or `append`. A full override changes only the summary instruction sent to the model. The conversation's system prompt, replayed history, tool definitions, and checkpoint framing are preserved. Choose a separate summary model with `/dcp-summary-model`. [Prompt configuration](docs/help.md#custom-compaction-prompt)
- **Handles images and shows what was compacted.** User images and tool screenshots can reach the summary model. Expand a compaction card with `Ctrl+O` to see the engine, trigger, summary model, token estimates, and what was summarized, pruned, or offloaded. [Usage and troubleshooting](docs/help.md#compaction-and-model-selection)

## In Pi

| Command | Action |
| --- | --- |
| `/dcp-compact` | Run DSH compaction manually. |
| `/dcp-status` | Show the active engine, settings, and context estimates. |
| `/dcp-summary-model` | Choose the model that writes summaries. |
| `/skill:dcp-migrate-to-dsh` | Export a Pi session or import it into a DSH backend. |
| `/skill:dcp-import-from-dsh` | Choose a local DSH session and import it into a confirmed Pi workspace. |

For scripts, use `dcp-session migrate --help` for Pi → DSH and `dcp-session import-dsh --help` for DSH → Pi.

## Project links

[Usage](docs/help.md) · [Tests](docs/testing.md) · [Publishing](docs/publishing.md) · [Changelog](CHANGELOG.md)

[MIT license](LICENSE) · [Third-party notices](vendor/THIRD-PARTY-NOTICES)
