# Testing DCP

Clone the repository with its Git history and install dependencies with `npm ci`. Use Node.js `^24.22.3 || >=26.13.1`. Tests use synthetic sessions and stub providers.

| Command | Coverage |
|---|---|
| `npm run check` | Type checks, verifies and rebuilds the vendored runtime, builds the extension and CLI, and runs the regression suite |
| `npm run test:package` | Packs the release, installs it in isolation, verifies bundled upstream sources, rebuilds them, and exercises image handling and the pi loader |
| `npm run test:resume -- 1.10.0` | Installs the DCP tarball, tests automatic and manual image compaction on pi 1.10.0, and checks resume and DSH migration from released DCP 0.2.2b3 sessions. Pass another exact version to check a candidate upgrade |
| `npm run test:dsh-backend` | Installs the released DSH 0.3.0-rc.1 JSONL backend in isolation and checks listing, history, and Pi round trips with a retained image in both encodings |
| `npm run vendor:verify -- /path/to/deepseek-harness` | Compares the vendored source closure byte for byte with the matching upstream checkout and dependencies |

The normal regression suite covers DSH pressure and overflow policy, Esc cancellation, signed thinking and tool schemas, summary model selection, journal replay, native checkpoints, attachment handling, and a native DSH checkpoint import. To rerun the image migration and upstream differential tests after a build, use:

```bash
node --import tsx --test test/images-convert.test.ts test/differential.test.ts
```

The resume test installs the built npm tarball in a temporary directory and loads its extension in the candidate pi SDK. It exercises automatic compaction and pi's manual compaction path with a retained PNG. Both paths must save a native compaction checkpoint and image assets, continue with the summary and retained image, and preserve them when the session is reopened.

Run `node --import tsx --test test/migration.test.ts` on Windows or Linux to test explicit destination selection, read-only planning, stale plans, duplicate IDs, encoding conflicts, and opt-in recovery of Pi entries. The GitHub Actions matrix runs this test on both hosts. For desktop release checks, also open a synthetic imported session in the target app and verify its history.

Engine-switch tests verify history replay and the next checkpoint in all six directions across the three engines. The settings suite checks that explicit `latest` and a pin on the current version persist separately over a global pin. History tests cover two checkpoints, sibling exclusion, journal previews, pagination and omitted blocks. Migration fixtures cover rewind and SQLite detection. Settings tests cover workspace precedence, user defaults, scope resets, and cancelled changes.

The reverse workflow test probes configured and missing local stores, lists a Zstandard session from a custom store, and imports it into a different Pi workspace. It uses Pi's own session manager to open the history and confirm that the default picker lists it from the chosen workspace.

The test also generates a native pi checkpoint and a separate snapshot cut at the DCP journal commit using an earlier DCP release. On the candidate pi it checks that the next provider request contains the old summary, a retained message and the new user request. It disables fresh summarization during replay so a lost checkpoint fails the test. It runs the CLI in both directions, checking for inactive branch leakage, native context edits, archive fidelity and continued work after adding a message in DSH.

The baseline bundle comes from Git commit `1f43099c0273a3edcbe5353a4aaf32884efd1fc9`. The candidate pi package is installed from npm into a temporary directory. If a shallow clone lacks the baseline, fetch the `v0.2.2-b3` tag before running the test. Other builds and the unit suite can run without that Git history.

The **Pi session compatibility** workflow runs the same test on Ubuntu and native Windows for the current supported Pi version. Run it manually with an exact candidate pi version when qualifying its successor. On Windows, run `npm ci` and `npm run test:resume -- 1.10.0` in a native terminal with Windows Node.js and Git for Windows available on `PATH`. Both platforms use stubbed provider responses to verify session behavior. Summary quality with a live model is outside the test's scope.

## Observation: task corrections carry over after compaction

**Status: observe over time.** In a November 2026 zup session, the user clarified that a specific prompt-enhancement workflow took a reference image and used I2I. The checkpoint restated that choice as a general preference. The reported symptom was that later workflow designs also used I2I, including when the new task called for a fresh image from text. How often this occurs in normal long-running sessions remains open.

In a controlled replay, DeepSeek Flash planned a separate poster workflow whose form had exactly three text fields. Each condition ran eight times. Both checkpoint variants also preserved the reference-image input when resuming the original enhancer in all eight trials.

| Behavior on the new task | Recorded wording | Correction scoped to the original workflow | No checkpoint |
|---|---:|---:|---:|
| Added a required reference image | 5/8 | 1/8 | 0/8 |
| Included I2I in the processing steps | 7/8 | 6/8 | 0/8 |

Explicit scope reduced the extra input requirement in this fixture. I2I routing persisted in six of eight scoped trials. Keep the scope rule in the experiment and retain the existing default summary behavior while collecting more cases. For future reports, record the DCP and DSH versions, model, compaction trigger, a redacted correction with its original task, and what the subsequent plan actually did. Check both required inputs and processing steps.

The optional harness uses Pi's configured credentials and sends a de-identified fixture. Run `node --import tsx scripts/test-correction-scope.ts deepseek deepseek-flash 8 text-form` to reproduce the fixed-form test. Use `checkpoint` for the less constrained poster request or `summaries` for two successive compactions before continuation. The harness prints the checkpoints or workflow plans as JSON for review.
