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

DCP 0.4.0-b1 supports **Pi 1.12.0**. Its engines are **DSH 0.4.0-rc.1** (default), **0.4.0-alpha.1**, **0.3.0-rc.1**, **0.2.3-alpha.4** and **0.2.3-alpha.2**. Use `/dcp-setting engine` to follow `latest` or pin a version. The workspace setting overrides the user default. A switch applies to future compactions. Existing Pi checkpoints and committed DCP journals remain readable independently of the selected engine.

DCP 0.4.0-b1 offers separate choices for `latest` and `0.4.0-rc.1`. When a DCP update changes the default, only `latest` follows it. Explicit workspace `latest` overrides a global pin.

## Upstream compatibility checks

### 2027-01-02 · DSH 0.4.1-alpha.2

- [Alpha 2](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.1-alpha.2) retained Alpha 1’s compaction implementation and summary prompt. All 15 comparisons with Alpha 1 matched. The two prompt changes from RC1 described below still apply.
- On Linux, the candidate passed 392 upstream compaction tests and 128 tests in a temporary DCP integration. Checkpoints survived reopening and recompaction in both directions with RC1 and Alpha 1. In two simulated failures the new pre-append hook rejected a summary or checkpoint message. The original context stayed readable and RC1 could retry compaction.
- [Linux and Windows checks](https://github.com/HanqingTony/dsh-compact-pi/actions/runs/53241075510) passed all 158 Pi 1.12.0 regression tests and recovery. Alpha 2’s JSONL backend listed, read and continued image sessions exported for RC1. Both plaintext and Zstandard round trips passed. Windows CI remained incomplete after the npm lookup failed. A separate native Windows run confirmed lookup, installation and command loading. The default engine and direct export list are unchanged.

### 2026-12-30 · DSH 0.4.0-rc.2 and 0.4.1-alpha.1

- The [RC2](https://github.com/HanqingTony/dsh-compact-pi/actions/runs/52645231569) and [Alpha 1](https://github.com/HanqingTony/dsh-compact-pi/actions/runs/52645248146) runs passed all 158 regression tests and compaction recovery on Linux and Windows with Pi 1.12.0. Both Windows jobs ended as `INCOMPLETE` when the npm version lookup failed. A separate native Windows check confirmed the lookup, npm installation, registration of all five DCP commands and the output of `/dcp-status`.
- Both npm `latest` and `next` pointed to [0.4.0-rc.2](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.0-rc.2). All 209 files other than `package.json` in the RC1 snapshot bundled with DCP 0.4.0-b1 matched byte for byte. All 15 behavior comparisons matched. RC1 remains the bundled default.
- [0.4.1-alpha.1](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.1-alpha.1) removed two instructions about avoiding tool calls and merging facts from prior checkpoints. Request text differed in 10 of 15 cases. All 15 matched after excluding only those instructions from the comparison. Separate boundary tests showed that the shorter instruction can change the output cap and which messages reach the summary model. Upstream estimates the native instruction before DCP applies `override`.
- On Linux each candidate passed 392 upstream compaction tests, 128 tests in an isolated DCP adapter and bidirectional restore, continuation and recompaction tests with RC1. Alpha's Cordis still supports `ctx.plugin` but deprecates it in favor of `ctx.use`.
- Both official JSONL backends listed, read and continued image sessions exported for RC1. Plaintext and Zstandard round trips passed before and after continuation. Neither candidate is a direct export target. Tests used synthetic sessions and stub models. Live summary quality and desktop UI behavior remain unverified.

### 2026-12-27 · DSH 0.4.0-rc.1 integration

- DCP 0.4.0-b1 follows 0.4.0-rc.1 with `latest` and keeps Alpha 1 and all earlier pins. All 236 snapshot files matched the tagged upstream checkout byte for byte. Small windows adjust only implicit budgets. Same-model summaries inherit the current supported Pi thinking level.
- DCP 0.4.0-b1 accepts 0.4.0-rc.1 as a direct target. Its official JSONL backend passed plaintext and Zstandard tests on Linux and native Windows with images, history reads, continuation and reimport. Alpha 3 remains outside the direct target list.
- Linux and native Windows each passed 158 tests on Pi 1.10.0 and 158 on Pi 1.12.0. Both platforms passed Pi 1.12.0 automatic and manual compaction, image and session recovery checks. All 20 switches across five engines covered native checkpoints and journal-only sessions. Tests used synthetic sessions and stub models. Provider cache hit rates and desktop UI behavior remain unverified.

### 2026-12-27 · DSH 0.4.0-rc.1 and 0.4.0-alpha.3 before integration

- [RC1](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.0-rc.1) and [Alpha 3](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.0-alpha.3) have identical compaction source. Compared with bundled Alpha 1, the default trigger ratio rises from 80% to 90% and headroom drops from 65,536 to 32,768 tokens. The trigger calculation no longer subtracts the per-request output budget. Automatic pressure compaction skips the initial tool-result pruning pass. Overflow recovery can still prune.
- All 364 upstream RC1 tests for compaction, image offloading and tool-result pruning passed. Each candidate matched Alpha 1 in 12 of 15 comparisons. Lowering the small-window fixture's minimum summary budget to satisfy the new validation raised that to 14 of 15. The remaining difference was the pruning pass. Both candidates exchanged checkpoints with Alpha 1 in both directions, with recent dialogue quotes enabled and disabled. Restore, continuation, recompaction and readback passed.
- Both JSONL backends listed, read and continued image sessions exported for 0.3.0-rc.1. Unchanged and continued sessions returned to Pi in both plaintext and Zstandard tests. This comparison used the earlier direct export target list.
- Each candidate passed 15 comparisons when loaded into a temporary copy of the adapter on Pi 1.12.0 for Linux. A separate probe showed that the Pi adapter does not yet forward the session reasoning effort for same-model summaries. Live model cache hits, native Windows and desktop clients were outside this run. Alpha 1 was the baseline for this comparison.

### 2026-12-27 · Pi 1.12.0

- The 16 JavaScript files checked for sessions, message conversion, compaction and extensions were byte-identical in the npm packages for Pi 1.11.0 and [1.12.0](https://github.com/earendil-works/pi/releases/tag/v1.12.0). The DCP development build passed 130 tests each on Pi 1.10.0 and 1.12.0 on Linux.
- Published DCP 0.3.0-b1-rc1 (RC1 engine) and the development build (Alpha 1 engine) both passed direct upgrades from 1.11.0 to 1.12.0. After automatic and manual compaction, native and journal-only sessions preserved summaries and images in the next request with new input.
- A fresh `pi install npm:dsh-compact-pi@latest` succeeded. Installing Pi and DCP as direct dependencies in the same npm project still triggers `ERESOLVE` because the optional Pi peer is pinned to 1.10.0. This run used synthetic sessions and stub models. Native Windows remains untested for this update and the declared host target is unchanged.

### 2026-12-25 · DSH 0.3.0-rc.5 and 0.4.0-alpha.1

- On Linux we checked npm `latest` (RC4), `next` ([RC5](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.5)) and `alpha` ([0.4.0-alpha.1](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.0-alpha.1)). All three JSONL backends listed, read and continued an RC1 image session in plaintext and Zstandard. Both unchanged and continued sessions returned to Pi. Pi 1.10.0 and 1.11.0 each passed 103 regression tests. The previously recorded same-project npm peer conflict remains.
- RC5 matched the bundled RC1 compaction source and passed all 15 comparisons. Alpha 1 quotes recent messages in checkpoints by default and changes summary request sizing and overflow retries. Even after the reference harness switched to the new `agent/request-finish` event, 8 of 15 cases differed from RC1. The development build routes overflow and image offload through the new event for Alpha 1.
- Synthetic V4 text checkpoints passed restore, continuation, recompaction and readback in both directions between RC1 and Alpha 1. The development build adds the Alpha 1 engine and keeps the direct migration target list unchanged. This run did not cover native Windows, desktop clients or live models.
- The development build passed 130 tests each on Pi 1.10.0 and 1.11.0 on Linux. All 15 Alpha 1 comparisons against the unmodified plugins passed. All twelve engine switches passed with native and journal-only checkpoints. Both Pi versions reopened an Alpha 1 whole-history checkpoint with RC1 and passed both forms of the offline DSH round trip.

### 2026-12-24 · Pi 1.11.0 and DSH 0.3.0-rc.4

- On Linux both Pi 1.10.0 and 1.11.0 passed 103 tests. The direct upgrade preserved summaries and images for native and journal-only checkpoints. Offline migration message and projection hashes matched. The [existing Ubuntu and Windows workflow](https://github.com/HanqingTony/dsh-compact-pi/actions/runs/51457203135) also passed compaction, reopening and legacy session recovery on 1.11.0. The expanded checks ran only on Linux this time.
- Pi 1.11.0 successfully installed the plugin with `pi install npm:dsh-compact-pi@0.3.0-b1-rc1`. Installing both packages as direct dependencies in the same npm project triggered `ERESOLVE` because the optional peer still specifies 1.10.0. The declared support target remains 1.10.0.
- The DSH CLI npm `latest` was RC4. Its plaintext and Zstandard JSONL backends listed and opened RC1 exports with images, including continuation and reimport into Pi. The two flagged changes in session projection and its cache were comments. RC4 remains unavailable as a selectable engine or direct migration target.

### 2026-12-15 · Pi 1.10.0 and DSH 0.3.0-rc.2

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
| 0.4.0-rc.1 | V4 JSONL | V4 JSONL with supported records |

The list covers plaintext and Zstandard JSONL stores. DSH SQLite and remote stores are outside this list. A Pi archive imported unchanged restores the original Pi entries. Native DSH sessions and exports continued in DSH import as a linear Pi session from the active surface. The guided workflow previews the exact destination and any known change in retained context before it writes. If essential data cannot be converted, it stops and preserves the source.

## Validation before expanding support

Run `npm run compat` after an upstream release and review the reports in `.compat/`. Use `npm run compat -- --pi-only` to focus on Pi. See the [upgrade check procedure](testing.md#check-an-upstream-update).

- Test the candidate Pi with automatic and manual image compaction, checkpoint and journal replay, and session listing from the confirmed workspace.
- Test old-to-new and new-to-old engine switches on the same session. Check that the old checkpoint is replayed and that the next checkpoint records the selected engine.
- Exercise both migration directions against the DSH backend. Verify that it lists and opens the imported session. Cover an unchanged round trip and a round trip after continuation, including attachments.
- Adapt the Cordis host when upstream service contracts change. Change the migration adapter when persisted records change. Keep the upstream compaction code byte-identical.

[User guide](help.md) · [Test commands](testing.md) · [Upstream snapshots](upstream-update.md)
