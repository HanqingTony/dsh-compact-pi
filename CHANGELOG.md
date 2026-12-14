# Changelog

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
