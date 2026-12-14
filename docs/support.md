# DCP version support

[简体中文](support.zh-CN.md)

## Release names

DCP releases use `<DSH base>-b<DCP build>-<DSH prerelease>`. Git tags add `v`. For example, `v0.2.3-b7-a4` is DCP build 7 for the DSH 0.2.3 series, with **0.2.3-alpha.4** as its default engine. Use `a` for alpha, `b` for beta, and `rc` for release candidates. A final DSH release uses the `stable` suffix. Increment the DCP build number within the same DSH base version.

## Three independent support rules

| Area | Support rule |
| --- | --- |
| Pi host | Maintain the latest validated stable Pi release at DCP release time. Verify Linux and native Windows. Update the supported host when the next Pi version passes. |
| DSH engines | Follow the newest validated engine bundled with DCP by default. Keep selected older versions as stable options. Each engine uses its own unmodified upstream source snapshot and matching Cordis services. |
| Session migration | Validate each DSH version, direction, and backend separately. Engine selection has no bearing on which sessions can be migrated. A matching file-format version alone does not establish compatibility. |

The target Pi version for this build is **1.10.0**. Its engines are **DSH 0.3.0-rc.1** (default), **0.2.3-alpha.4** and **0.2.3-alpha.2**. Use `/dcp-setting engine` to follow `latest` or pin a version. The workspace setting overrides the user default. A switch applies to future compactions. Existing Pi checkpoints and committed DCP journals remain readable independently of the selected engine.

`latest` and `0.3.0-rc.1` are separate choices. They run RC1 today. When a DCP update changes the default, only `latest` follows it. Explicit workspace `latest` overrides a global pin.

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
