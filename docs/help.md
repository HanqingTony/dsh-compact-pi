# DCP usage and troubleshooting

Install from the [Pi package catalog](https://pi.dev/packages/dsh-compact-pi) with:

```bash
pi install npm:dsh-compact-pi@latest
```

Use the explicit tag while the npm release has a prerelease version. The GitHub tag is also available:

```bash
pi install git:github.com/HanqingTony/dsh-compact-pi@v0.4.0-b1
```

Restart pi or run `/reload` while idle. `/dcp-status` shows the loaded DCP and DSH versions. DCP 0.4.0-b1 targets Pi 1.12.0 and needs Node.js `^24.22.3 || >=26.13.1`. See the [support matrix](support.md) for tested versions. From a full Git checkout, use [`npm run compat`](testing.md#check-an-upstream-update) to check newer releases without updating your installed plugin.

### Update or switch installation sources

Use `pi update --extensions` to update installed Pi packages, or `pi update npm:dsh-compact-pi@latest` to update only DCP from npm. If you pinned a Git tag, install the next tag explicitly. An unpinned `git:github.com/HanqingTony/dsh-compact-pi` installation follows the default branch.

Keep one DCP source in `pi list`. Remove a previous source with `pi remove <source>` when switching installation methods. Check both the user and project entries if commands appear twice. Run `/reload` after changing the installed package.

To try a built checkout for one run, use `pi --no-extensions -e /absolute/path/to/dsh-compact-pi/dist/index.js`.

## Compaction and model selection

- `/dcp-compact` runs manual DSH compaction when pi is idle. The ordinary `/compact` command also reaches DCP when pi admits the operation.
- `/dcp-summary-model` opens a picker for the project default summary model. The chosen model writes the summary and the active session model continues the conversation.
- `/dcp-summary-model reset` restores automatic summary model selection for the project default. DSH prefers the last model that answered, then the most recent request route. An exact `modelPolicies` override still takes precedence.
- Expand a compaction card with `Ctrl+O` to check the engine, model and token estimates. See the [policy settings](#compaction-policy) for pressure, retention and output budgets.

If a historical summary model is unavailable in pi, use the picker to select an available model. If a model has a small context window, check `/dcp-status` and set a headroom budget that fits. An unsupported attachment warning leaves the original context available. Use the exact warning and the version shown by `/dcp-status` when reporting a problem.

### Configure the prompt and engine in Pi

Run `/dcp-setting` while Pi is idle. The top of the menu shows the effective engine and summary prompt. Select **Workspace** or **Global** under **Save settings for**, then edit either setting. The selected scope applies to subsequent edits in that menu. A checkmark shows the saved choice in each group. Closing the menu reloads Pi after edits. Use `/dcp-setting prompt` to focus **Edit custom summary prompt** or `/dcp-setting engine` to start in the engine group.

DCP stores the custom text and its mode separately in the same configuration entry. The multiline editor changes only the text. Choose **override** or **append** to use it. Switching to **dsh native** or **Inherit global** keeps the text in that scope's configuration. Text from a previous settings-menu draft can still be recovered by editing or selecting a mode.

Choose `latest` for the newest validated engine bundled in DCP, or pin one of the displayed DSH versions. Confirm the effective engine and prompt mode with `/dcp-status`. The selected engine supplies the upstream instruction for `native` and `append`. The `override` text is used with every engine.

DCP 0.4.0-b1 resolves `latest` to `0.4.0-rc.1`. Pin `0.4.0-rc.1` to keep that engine across upgrades, or choose `0.4.0-alpha.1` for the previous pressure and pruning rules. Engine selection is independent of the migration target. For example, set `"compactionEngine": "latest"` in the workspace to follow DCP updates despite a global pin. Choose **Inherit global** to use the global pin again. Selecting a version such as `0.2.3-alpha.4` keeps that version across updates.

### Recall earlier messages

Run `/dcp-history` to preview checkpoints, or `/dcp-history search terms` to search original text on the current branch. Results appear newest first. Select an entry for a preview of up to 6,000 characters. The read-only `dcp_history` model tool accepts a literal `query`, or an entry `id` and character `offset` for longer messages. Without an ID, the offset counts results in pages of up to 12.

Search includes user, assistant and tool-result text from the original log, including text previously pruned from the prompt. It skips thinking, images, tool arguments and previous recall results. Retrieved text can enter the model request. Other branches and sessions are excluded. Only history still present in Pi can be recalled.

### Custom compaction prompt

Set `summaryPrompt` in the project's `.pi/dcp.json` or set a user-wide default in `~/.pi/agent/dcp.json` (or `$PI_CODING_AGENT_DIR/dcp.json`). The project setting takes precedence.

- `native` (shown as `dsh native` in the menu) uses DSH's upstream instruction and is the default when both settings are absent.
- `override` sends your `text` in place of the original instruction. Include any desired summary structure in your text.
- `append` adds your `text` after the original instruction.

```json
{
  "summaryPrompt": {
    "mode": "native",
    "text": "Record factual information needed to resume work. For each decision, include the task, circumstances and scope in which it applies."
  }
}
```

`native` leaves any saved `text` inactive. Omit `mode` at workspace scope to inherit the global selection while keeping workspace text. Older DCP versions that reject text in native mode require an upgrade to read this configuration. The setting applies to new manual and automatic summaries. Run `/reload` while idle and check the active mode with `/dcp-status`.

### Compaction policy

Set `policy` in the project's `.pi/dcp.json`. For example, a small context window can use smaller headroom, output and retention limits:

```json
{
  "policy": {
    "headroomTokens": 2048,
    "maxTokens": 4096,
    "minSummaryTokens": 1024,
    "quoteTokens": 4096
  }
}
```

DSH 0.4.0-rc.1 defaults to 32,768 tokens of headroom and a 65,536-token summary cap. If you specify `headroomTokens` and omit `maxTokens`, the cap inherits that headroom. Both 0.4 engines fit the output to the space left in the summary model’s window. Set `auto: false` under `policy` for manual compaction only. Exact `modelPolicies` can override policy and the summary model. Set top-level `audit: false` to omit detailed DSH events while retaining checkpoint replay and provenance.

#### DSH 0.4.0-rc.1

- Automatic compaction starts at the lower of 90% of the context window and the window size minus headroom. It skips the initial tool-result pruning pass. Overflow recovery can still prune, and the summary request can shorten long tool results.
- Check `/dcp-status` for the effective threshold, headroom and minimum summary budget. If the default headroom would fill a small window, DCP reserves the space above the ratio threshold. If the implicit `minSummaryTokens` exceeds the output space at that threshold, DCP uses the upstream fitted cap for this model. A separately routed summary model uses its own window. These adjustments stay in memory.
- DCP respects explicit budgets. An impossible pressure budget produces a warning and lets the turn continue. Lower `minSummaryTokens` or `thresholdRatio`, or increase headroom within the model window. For example, with a 12,000-token window, 512 headroom and a 2,048 output cap, the default trigger is 10,800 and the fitted minimum is 900.
- When Pi exposes a supported thinking level, summaries using the current provider and model inherit that level. A different summary model retains its own defaults.

#### Both 0.4 engines

By default, a checkpoint contains the summary followed by `<recent-messages>`. This section quotes recent dialogue and tool steps as text. Unanswered input and tool results still awaiting a response stay outside a normal manual or pressure checkpoint. A completed conversation may fit entirely into one checkpoint.

- `quoteTokens` defaults to 32,768 and `quoteRatio` to 0.16 of the model window. The smaller limit applies. Set `quoteTokens: 0` to disable quotes, or `quoteBeforeSummary: true` to move them ahead of the summary. Set `includeFailedToolCalls: true` to include failed tool calls and their errors.
- Set `retainTail: true` to keep recent messages in their original form during automatic pressure compaction. This activates `retainTokens` or `retainRatio` and disables quotes. Manual and overflow compaction use a zero tail budget. The 0.3 and 0.2 engines use their own retention rules.
- If the summary input leaves too little room for output, the engine can shorten long tool results in the request, then omit older messages while protecting a leading checkpoint. `minSummaryTokens` defaults to the smaller of 16,384 and `maxTokens`. `maxSummaryOmissions` defaults to three rounds. Set it to zero to disable omission. `maxPressureFailures` defaults to three. The older `compactionRetries` option remains stored for earlier engines.
- A message omitted from the summary request can contain an image. Expand the card with `Ctrl+O` to see how many messages were omitted. Search the original Pi log with `/dcp-history`. DCP preserves inactive engine settings on disk when you change pins.

## Move a session between pi and DSH

DCP 0.4.0-b1 accepts `0.4.0-rc.1` as a direct JSONL target. The Alpha 1 engine pin does not enable an Alpha 1 export target. See the [validated JSONL versions](support.md#dsh-migration-list). A DSH rewind imports its active branch as a linear Pi session. DCP stops if it detects `.segments/sessions.sqlite` in the selected root. Select a separate, confirmed JSONL store for direct migration.

Run `dcp-session migrate` in a terminal, or ask the `dcp-migrate-to-dsh` skill to guide you. The skill asks one key question at a time and waits for your answer. Once the destination and any conflicts are settled, it shows the exact output path and asks whether to write. Agents use `migrate plan` and `migrate apply` to keep the preview and write separate. See the [command examples](../skills/dcp-migrate-to-dsh/references/commands.md).

- **Portable export** writes a new folder under the export directory you choose. Move that whole folder to keep the JSONL and images together.
- **Direct import** uses the target backend's version, profile, data home, session directory, workspace, and encoding. Run on the target machine. On Windows, use Windows Node.js and Windows paths. On Linux, use the data paths of the backend your desktop client actually connects to.
- **Conflicts** stop the default plan. You can explicitly choose a new session ID while preserving the existing one, or recover the Pi entries from a recognized mixed log while preserving the original file. Encoding mismatches require a corrected target configuration.

The import receipt confirms a write. Open the imported history in the chosen Desktop or TUI, or run `migrate verify-web` to check both the list and history of the approved Web instance.

### Import from DSH into Pi

In the Pi workspace where you want to use the imported conversation, say “从 DSH 导入一个会话” or run `/skill:dcp-import-from-dsh`. The skill checks local DSH backends, shows sessions from the selected backend, then asks where Pi should store the import. Confirm the Pi workspace and exact output path before writing. Open `/resume` in the confirmed workspace or use the receipt's `pi --session` arguments.

To make a local backend available by name, add `dshBackends` to the current project's `.pi/dcp.json`. Each name maps to an absolute `home` for the DSH data and attachments, and optionally an absolute `sessionRoot` if it differs from `<home>/sessions`.

```json
{
  "dshBackends": {
    "desktop": { "home": "/home/you/.dsh-desktop" }
  }
}
```

Without a recorded backend, DCP suggests readable local stores from `DSH_HOME` and the default `~/.dsh`. You can supply another data home and session root from the same machine. The selector supports DSH V4 plaintext and Zstandard logs. See the [version support list](support.md#dsh-migration-list). Use Windows paths when running on native Windows. On the command line, `dcp-session import-dsh --help` lists the same five scripted steps.

### Low-level conversion

The CLI can also run low-level conversions for scripts. In a checkout use `node dist/dcp-session.mjs --help`. Exit the active source session or work from a copy.

```bash
dcp-session pi2dsh-import session.pi.jsonl
dcp-session pi2dsh session.pi.jsonl exported.dsh.jsonl
dcp-session dsh2pi exported.dsh.jsonl imported.pi.jsonl
pi --session imported.pi.jsonl
```

`pi2dsh-import` writes a new session into a supported DSH V4 store and prints its ID and working directory. Open it in DSH's session picker or run `dsh-tui --resume <session-id>` from that directory. The default store is `$DSH_HOME/sessions` with Zstandard encoding. Pass the configured session root as the second argument for a custom profile. Add `--plain` for profiles using plaintext JSONL. An existing session with the same ID and workspace is left intact.

In Pi, request a migration or run `/skill:dcp-migrate-to-dsh`. To invoke it from DSH, copy the [skill directory](../skills/dcp-migrate-to-dsh) into `$DSH_HOME/skills` (default `~/.dsh/skills`). Both hosts need access to the converter and source file.

The export archives pi entries, including the branch tree, and gives DSH the active compacted context. Reimporting an unchanged export restores the archived pi entries. Reimporting a session after continuing in DSH uses the live DSH context as a linear pi session. Keep the original file for its full history and host-specific metadata.

The CLI report counts archived source messages, which may exceed the number shown in DSH. Incomplete tool exchanges are kept in the Pi archive and omitted from the DSH active context.

Image references use `DSH_HOME`, which defaults to `~/.dsh`. Keep that attachment store with the logs when moving them across machines. If image import reports a missing object, point `DSH_HOME` at the corresponding store.

If old messages seem to disappear after a pi upgrade, confirm that the session path and branch are correct. A standard pi session shows the latest active summary and retained messages while the raw JSONL still holds the earlier entries. Files written by the v0.1 core patch need [legacy migration](native-session-codec.md). A file containing both DSH events and appended pi entries requires separate recovery of each part.
