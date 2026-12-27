# Changelog

## [0.4.0-b1] · 2026-12-27

### 中文

DCP 0.4.0-b1 支持 Pi 1.12.0，默认压缩引擎为 DSH 0.4.0-rc.1。原来选择 `latest` 的会话会从下一次压缩起使用新引擎。固定版本的用户继续使用原来的引擎。

#### 压缩与恢复

- 新增 0.4.0-rc.1 和 0.4.0-alpha.1 两套原版 Cordis 插件。保留 0.3.0-rc.1、0.2.3-alpha.4、0.2.3-alpha.2。可用 `/dcp-setting engine` 在五个固定版本和 `latest` 之间切换。
- 默认引擎将触发比例从 80% 调至 90%，预留空间从 65,536 降至 32,768 tokens，不再从触发点额外扣除单次输出预算。达到阈值后直接生成摘要。上下文溢出时仍可裁剪工具结果。
- 0.4 系列检查点默认引用近期对话和工具步骤。已回答的历史可以全部收进检查点，尚未处理的输入和工具结果仍保留在活动上下文。再次压缩时保护开头的旧摘要。展开压缩卡片可查看摘要请求省略的消息数。
- 同模型摘要请求沿用 Pi 当前支持的推理档位。小窗口只调整未显式指定的预算，具体数值见 `/dcp-status`。已有配置文件保持不变。自定义最低摘要预算过高时，请检查 `minSummaryTokens`、`thresholdRatio` 和 `headroomTokens`。

#### 迁移与升级

- 迁移向导新增 DSH 0.4.0-rc.1 直接目标，覆盖明文和 Zstandard 两种 V4 JSONL 存储。验证了带图会话的列表、历史读取、原样导回及续写后导回。选择 Alpha 1 引擎不会把它加入迁移目标。
- Pi 版本声明和锁文件同步到 1.12.0。新增 `npm run compat`，用于隔离检查上游版本、插件加载、压缩恢复和会话迁移。
- Linux 和原生 Windows 上验证了五个引擎间 20 种切换，覆盖原生检查点与仅含 DCP 日志的会话。测试使用合成会话和模拟模型，未测真实模型缓存命中率或桌面端界面。

### English

DCP 0.4.0-b1 targets Pi 1.12.0. The next compaction on `latest` uses DSH 0.4.0-rc.1. Existing exact engine pins stay in effect.

#### Compaction and recovery

- Bundle the original Cordis plugins for 0.4.0-rc.1 and 0.4.0-alpha.1 alongside 0.3.0-rc.1, 0.2.3-alpha.4 and 0.2.3-alpha.2. Use `/dcp-setting engine` to choose a pin or follow `latest`.
- The default engine raises the pressure ratio from 80% to 90%, reduces headroom from 65,536 to 32,768 tokens and stops deducting the per-request output budget from the trigger. Automatic compaction goes straight to summarization. Overflow recovery can still prune tool results.
- Both 0.4 engines quote recent dialogue and tool steps by default. A checkpoint can replace all answered history while pending input and unread tool results stay active. Input reduction protects a leading checkpoint. Expand the card to see omitted message counts.
- Same-model summary requests inherit the active supported Pi thinking level. DCP adjusts implicit budgets for small windows in memory. Use `/dcp-status` to inspect the effective limits. If an explicit summary floor no longer fits, review `minSummaryTokens`, `thresholdRatio` and `headroomTokens`.

#### Migration and upgrades

- Add DSH 0.4.0-rc.1 as a direct V4 JSONL destination. Tests cover plaintext and Zstandard, listing, history reads, retained images and round trips with and without continuation. Selecting Alpha 1 as an engine does not enable it as a migration destination.
- Align the Pi peer declaration and lockfile with 1.12.0. Use `npm run compat` for isolated upstream version, loading, recovery and migration checks.
- Tests on Linux and native Windows cover all 20 engine switches with native and journal-only checkpoints. They use synthetic sessions and stub models. Live model cache hits and desktop UI behavior were outside this run.

### Installation and update

```bash
pi install npm:dsh-compact-pi@0.4.0-b1
# Or install from GitHub
pi install git:github.com/HanqingTony/dsh-compact-pi@v0.4.0-b1
```

已安装 npm 版并跟随最新版本的用户可运行 `pi update npm:dsh-compact-pi@latest`。只保留一个安装来源。在 Pi 中执行 `/reload`，再用 `/dcp-status` 检查版本与引擎。

For an existing npm installation following `latest`, run `pi update npm:dsh-compact-pi@latest`. Keep one installation source. Run `/reload` in Pi and check the version and engine with `/dcp-status`.

## [0.3.0-b1-rc1]

### Engine selection and host

- Target Pi 1.10.0 and bundle the unmodified DSH 0.3.0-rc.1 plugins with the upstream in-memory session data service.
- Keep `latest`, `0.3.0-rc.1`, `0.2.3-alpha.4` and `0.2.3-alpha.2` as independent choices. The first follows validated updates. Each exact version stays pinned. The settings panel and status show the active policy.

### Session integrity and recall

- Map manual compaction boundaries back to the original Pi entry when messages repeat. Preserve nested tool argument timestamps in new fingerprints and replay older journals with their original fingerprint rules. Skip malformed journal slots with a warning.
- Preview checkpoints with `/dcp-history` and search original text with `/dcp-history <query>`. The read-only `dcp_history` tool pages through current-branch entries and excludes thinking, image data, tool arguments and its own outputs.

### Migration

- Support the RC1 JSONL backend in plaintext and Zstandard, including image round trips and sessions continued in DSH. Import a rewind from its active branch even when it inherited Pi archive records.
- Detect SQLite stores before direct migration and request a separate JSONL location.

## [0.2.3-b7-a4]

### Pi and compaction engines

- Target Pi 1.8.0. DCP now maintains the latest validated Pi host and tests it on Linux and native Windows.
- Bundle the unmodified DSH 0.2.3-alpha.4 compaction plugins and their Cordis services. The default follows the latest validated bundled engine. Pin 0.2.3-alpha.2 to keep using its compaction behavior.
- Switching engines affects future compactions. Saved Pi checkpoints and DCP journals remain readable in either direction. New compaction cards identify the engine version that generated the checkpoint.

### Settings and custom prompts

- Use `/dcp-setting` to configure the engine and summary prompt. Choose Workspace or Global once per menu. Workspace settings take precedence, with an option to inherit global settings.
- The settings window shows the effective engine and prompt mode, highlights saved choices with checkmarks, and scrolls with keyboard focus. The dedicated multiline prompt editor supports editing the saved text separately from mode selection.
- Configuration keeps the custom text when you select `native` or inherit global settings. `override` replaces the summary instruction and `append` adds to the selected engine's native instruction. Switching modes and editing text are separate actions.
- Use this release before saving a prompt that combines `native` mode with custom text. DCP 0.2.3-b6 rejects that combination.

### Session migration

- Support DSH 0.2.3-alpha.4 V4 JSONL migration in both directions, with plaintext and Zstandard storage. The existing version list remains available. See the [version support policy](docs/support.md) for the supported combinations.
- An unchanged archive restores the original Pi entries. Migrating the live DSH context after continuation creates a linear Pi session, and the migration plan shows that distinction before writing. Existing sessions receive a new ID only if the user chooses to import a copy.
- Validate Pi’s ability to list and open the migrated session in the selected workspace. The native DSH backend tests cover archive round trips, continued sessions, and retained images.

### Validation

- The regression suite has 79 cases, including independent differential tests against both upstream engines, same-session engine switching, prompt preservation, and settings navigation in short terminals.
- Release checks exercise Pi 1.8.0 image compaction and resume, older native and journal-only checkpoints, both JSONL encodings with the official DSH backend, and installation from the packed npm artifact.

## [0.2.3-b6]

- Configure the DCP summary instruction with native, override, or append mode. Set a user default in the Pi agent directory and override it per project.
- Add the DSH-to-Pi import skill and CLI workflow. Validate a local DSH store, list its sessions, confirm the target Pi workspace and exact path, and verify the imported history in Pi's session list.
- Remove legacy project-local comparison packages and load the installed DCP release in this workspace. Use Pi's explicit extension option to run the development checkout.

## [0.2.3-b5]

- Guide session migration one decision at a time. Confirm the target, resolve conflicts individually, and approve the exact output path before writing.
- Show a short destination preview in the terminal wizard. Scripted plans still return JSON.
- Record the compaction scope observation and provide an opt-in comparison harness. The default summary prompt remains the upstream prompt.

## [0.2.3-b4]

- Add `dcp-session migrate` and update the packaged skill to confirm the source, host, profile, and destination before writing. Support portable exports and direct imports for Windows Desktop, Linux desktop clients, Web, and TUI.
- Preview duplicate ID and mixed-log conflicts, require explicit approval before recovery or a new ID, and reject a plan when its source or destination changes.
- Write system messages inside their owning DSH step and preserve incomplete tool exchanges in the Pi archive. Verify imported Web sessions through both the list and history endpoints.

## [0.2.3-b3]

- Add `dcp-session pi2dsh-import` and the `dcp-migrate-to-dsh` skill. Import a selected Pi session directly into the DeepSeek Harness 0.2.3-alpha.2 store with its active summary, retained messages, images and archived Pi entries.
- Check the packaged extension on Pi 1.6.1. Run automatic and manual image compaction, session resume and bidirectional migration on native Windows and Ubuntu in CI.
- Make the CLI build and integration test runner work with Windows Node.js and preserve vendored source bytes across Git checkouts.

## [0.2.3-b2]

- Correct the lockfile integrity for `@aws/lambda-invoke-store@0.2.2` so a clean `npm ci` can install the development dependencies.
- Includes the summary model picker, bidirectional session migration, and pi compatibility tests introduced in 0.2.3b1.

## [0.2.3-b1]

- Export the active pi branch and its effective compressed context to DSH. Keep the original pi entries for unchanged round trips and import the live DSH surface after a session continues there.
- Add `/dcp-summary-model` to choose or reset the project default summary model and show the setting in `/dcp-status`.
- Sync the unmodified DeepSeek Harness `0.2.3-alpha.2` source snapshot (`4b399c39`).
- Adapt pi image limits to the upstream attachment encoder's separate hard byte limit and preferred size. Both use the same pi limit or the existing 1 MiB default.
- Use the upstream summary route projection, which prefers the last model that answered when no summary model is configured.
- Match the upstream Node.js requirement: `^24.22.3 || >=26.13.1`.
- Add an automated pi 1.5.2 and 1.6.0 resume and migration matrix, along with CLI help and maintenance documentation.

## [0.2.2-b3]

- Update the upstream DeepSeek Harness source snapshot to `0.2.2-rc.5` (`9c2670d3`), including shared error handling and session updates.
- Bundle the upstream-pinned Zod `4.6.6`. The existing pi adapter works with the new snapshot without source patches.

## [0.2.2-b2]

- Fix Esc during an ordinary tool call being reported as a DCP extension error even when no compaction occurred. Pi can invoke the context hook with an already-aborted signal after a tool returns; DCP now skips maintenance in that hook.
- Handle cancellation during a running context transform without rethrowing it as an extension failure, while preserving committed context changes.
- Add real pi SDK regression tests for tool and summary cancellation, no automatic retry after cancellation, and a subsequent user request.
- Keep automatic compaction and continuation policy unchanged; the upstream source snapshot is unchanged.

## [0.2.2-b1]

- Host the unmodified DeepSeek Harness compaction engine, token meter and tool-result pruner in Cordis through a pi extension.
- Support automatic, manual and overflow compaction, durable session checkpoints and branch-aware replay.
- Support user and tool-result images, upstream image offloading and attachment-aware session conversion.
- Add `/dcp-status`, `/dcp-compact` and Ctrl+O provenance and compaction statistics.
- Include the pinned upstream source closure and licenses; installation does not require a DeepSeek Harness checkout.

The displayed DCP version is `0.2.2b1`; the npm version is `0.2.2-b1`.
