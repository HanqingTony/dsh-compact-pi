# dsh-compact-pi (DCP)

[简体中文](README.zh-CN.md)

DCP is a Pi plugin that brings DeepSeek Harness (DSH) context compaction to Pi and supports session migration in both directions.

I tested several approaches to context compaction, and DSH's own implementation consistently gave me the best results on DeepSeek models. I find its compaction logic more carefully designed than that of most context compaction plugins in the Pi ecosystem. It also works well with other models. [The DSH Context System](https://deepseekdocs.com/en/docs/learn/core/context) · [How DeepSeek Harness Compacts Context](https://www.bytenote.net/article/deepseek-harness-compaction-subsystem)

DCP supports Pi 1.12.0 and defaults to DSH 0.4.0-rc.1. See the [support matrix and upgrade results](docs/support.md#upstream-compatibility-checks). From a full Git clone, run [`npm run compat`](docs/testing.md#check-an-upstream-update) to check new Pi and DSH versions in isolation.

## Install

```bash
pi install npm:dsh-compact-pi@latest
```

After installation, run `/reload` in Pi and use `/dcp-status` to see the loaded plugin and its settings.

For requirements and other ways to install, see the [Pi package catalog](https://pi.dev/packages/dsh-compact-pi) and the [usage guide](docs/help.md).

## Core features

### A real Cordis host

DCP runs the upstream DSH plugins unchanged, with Cordis dependency injection and lifecycle management. The DSH plugins handle automatic and manual compaction, token accounting, tool-result pruning, image offloading, and context overflow recovery. Pi manages its session files and branches.

[Compatibility](docs/compatibility.md) · [Maintaining the upstream source](docs/upstream-update.md)

Use `/dcp-setting engine` to follow the latest bundled engine with `latest` or pin a specific version. Both 0.4 engines can include recent dialogue and tool steps with the summary. With 0.4.0-rc.1, automatic compaction starts later by default and skips the initial tool-result pruning pass. Run `/dcp-history` to preview checkpoints or add search terms to find original messages on the current branch.

### Two-way session migration between DSH and Pi

DCP includes migration wizard skills you can start by asking in chat. Choose a session and confirm the destination in the wizard to write the migrated session. A Pi export gives DSH the compacted context of the active branch and archives the original Pi entries. Importing an unchanged export restores the full branch tree and metadata.

[Migration guide](docs/help.md#move-a-session-between-pi-and-dsh)

### Replace the summary prompt and preserve the request context

Customize the summary prompt in the configuration file with one of three modes: `native`, `override`, or `append`. Override replaces only the instruction sent to the summary model. It preserves the conversation's system prompt, replayed history, tool definitions, and checkpoint framing. Use `/dcp-summary-model` to choose a separate model for summaries.

[Prompt configuration](docs/help.md#custom-compaction-prompt)

### Images and compaction diagnostics

User images and tool screenshots can reach the summary model as part of the conversation history. Press `Ctrl+O` to expand a compaction card and see the engine, trigger, summary model, token estimates, and what was summarized, pruned, or offloaded.

[Usage and troubleshooting](docs/help.md#compaction-and-model-selection)
