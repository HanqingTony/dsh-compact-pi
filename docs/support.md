# DCP version support

[简体中文](support.zh-CN.md)

## Release names

Starting with the next release, DCP uses `<DSH base>-b<DCP build>`. Git tags add `v`. Increment the build number only when shipping a release in the same series. Omit upstream version suffixes and keep published versions and tags unchanged. For example, the next release in the 0.3.0 series would be `0.3.0-b2`, tagged `v0.3.0-b2`.

When upstream compaction behavior is unchanged and compatibility checks pass, record the results without adding an engine, incrementing the build number or publishing a release solely for that update. Keep exact DSH versions in release notes and engine manifests. Users can check the active engine with `/dcp-status`.

## Three independent support rules

| Area | Support rule |
| --- | --- |
| Pi host | Maintain the latest validated stable Pi release at DCP release time. Verify Linux and native Windows. Update the supported host when the next Pi version passes. |
| DSH engines | Follow the newest validated engine bundled with DCP by default. Keep selected older versions as stable options. Each engine uses its own unmodified upstream source snapshot and matching Cordis services. |
| Session migration | Validate each DSH version, direction, and backend separately. Engine selection has no bearing on which sessions can be migrated. A matching file-format version alone does not establish compatibility. |

The target Pi version for this build is **1.10.0**. Its engines are **DSH 0.3.0-rc.1** (default), **0.2.3-alpha.4** and **0.2.3-alpha.2**. Use `/dcp-setting engine` to follow `latest` or pin a version. The workspace setting overrides the user default. A switch applies to future compactions. Existing Pi checkpoints and committed DCP journals remain readable independently of the selected engine.

`latest` and `0.3.0-rc.1` are separate choices. They run RC1 today. When a DCP update changes the default, only `latest` follows it. Explicit workspace `latest` overrides a global pin.

## Upstream compatibility checks

On 2026-12-15 we ran the following checks with DCP `0.3.0-b1-rc1` on Linux and native Windows.

- **Pi 1.10.0** passed 99 regression tests on each platform. Separate checks covered isolated installation, automatic and manual compaction with images, and recovery of native checkpoints and journal-only sessions from Pi 1.5.2.
- **[DSH 0.3.0-rc.2](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.2)** passed 15 comparison tests on each platform. Upstream RC2 and the bundled RC1 engine showed the same compaction behavior in the tested cases.
- **Two-way migration** passed with plaintext and Zstandard JSONL. The RC2 backend listed and opened sessions exported for RC1 with images. Both unchanged archives and sessions continued in RC2 imported back into Pi.

**Support boundary**  DCP still defaults to RC1. RC2 is unavailable in the engine selector, and the migration wizard rejects RC2 as a direct target before writing. These checks used synthetic sessions and stub providers. They did not assess live summary quality or the desktop UI.

## DSH migration list

| DSH backend version | Pi → DSH direct import | DSH → Pi import |
| --- | --- | --- |
| 0.2.2-rc.1 | V4 JSONL | V4 JSONL with supported records |
| 0.2.2-rc.5 | V4 JSONL | V4 JSONL with supported records |
| 0.2.3-alpha.2 | V4 JSONL | V4 JSONL with supported records |
| 0.2.3-alpha.4 | V4 JSONL | V4 JSONL with supported records |
| 0.3.0-rc.1 | V4 JSONL | V4 JSONL with supported records |

The list covers plaintext and Zstandard JSONL stores. DSH SQLite and remote stores are outside this list. A Pi archive imported unchanged restores the original Pi entries. Native DSH sessions and exports continued in DSH import as a linear Pi session from the active surface. The guided workflow previews the exact destination and any known change in retained context before it writes. If essential data cannot be converted, it stops and preserves the source.

## Validation before expanding support

- Test the candidate Pi with automatic and manual image compaction, checkpoint and journal replay, and session listing from the confirmed workspace.
- Test old-to-new and new-to-old engine switches on the same session. Check that the old checkpoint is replayed and that the next checkpoint records the selected engine.
- Exercise both migration directions against the DSH backend. Verify that it lists and opens the imported session. Cover an unchanged round trip and a round trip after continuation, including attachments.
- Adapt the Cordis host when upstream service contracts change. Change the migration adapter when persisted records change. Keep the upstream compaction code byte-identical.

[User guide](help.md) · [Test commands](testing.md) · [Upstream snapshots](upstream-update.md)
