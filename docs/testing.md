# Testing DCP

Use Node.js `^24.22.3 || >=26.13.1` and a full Git clone. Tests use synthetic sessions and stub providers.

## Check an upstream update

Run `npm run compat` from the repository root. This checks the current platform. It resolves the official Pi and DSH CLI npm tags, records the selected GitHub releases and writes Markdown and JSON reports to `.compat/<UTC timestamp>/`. It uses disposable dependencies, agent directories and sessions. It leaves the working tree, global installs and release tags alone. Use a clean checkout for a reproducible result. The temporary copy includes edits to tracked files. New versioned snapshots under `vendor/v*/` are included. Add other new source files to the Git index before testing them.

| Command | Selection |
|---|---|
| `npm run compat` | Both npm `latest` versions. DSH `next` and `alpha` are listed for awareness. |
| `npm run compat -- --pi-only` | Latest Pi against the bundled DSH engine and the latest listed migration backend |
| `npm run compat -- --pi 1.11.0 --dsh 0.3.0-rc.4` | Exact upstream versions, including prereleases |
| `npm run compat -- --out /path/to/reports --strict` | Choose a report parent directory and exit 2 on REVIEW |

1. Check the locked baseline, build from source and verify package loading. A broken baseline prevents attributing a failure to the candidate.
2. Check npm peer resolution separately from runtime behavior. Exercise the previous supported Pi and the older 1.5.2 fixtures on the candidate. Check native and journal-only resume, image retention, branch isolation and migration. The candidate harness uses legacy peer resolution to allow runtime testing even when a peer pin conflicts.
3. Install the candidate in the temporary checkout, verify the actual SDK versions, then repeat type checking, regression tests and package loading. Exercise the candidate Pi CLI with the published npm DCP package in a separate agent home. Compare the upstream message and session projection hashes with the vendored Pi code used by offline migration.
4. Verify the newest listed JSONL producer independently of the default engine. For a different DSH candidate, compare tagged source paths and test its official backend with plaintext and Zstandard sessions. For an unlisted target, first assert that the direct plan is rejected. Use a fixture from the supported producer to test reading, listing, image retention, continuation and reimport separately.

**Reading the result**

- `PASS` means the selected checks passed on this platform.
- `REVIEW` flags a changed support declaration, dependency conflict, source drift or unlisted engine or migration target. Inspect the individual rows. By default this exits 0 with a warning in the manual workflow.
- `FAIL` means a test failed. `INCOMPLETE` means required evidence was unavailable, for example due to a dependency installation or network error. Both exit 1.

Use the manual **Pi session compatibility** workflow to check Ubuntu and native Windows, then compare the two reports. Enter exact versions for identical inputs across runners. Push and pull request jobs retain the pinned test suite. An upgrade check never edits the supported version list or publishes a package.

The DSH path comparison includes the bundled source inputs and core compaction and session source directories. It excludes package metadata and lockfiles. Review dependency changes separately. This check runs the bundled engines and probes candidate persistence. To certify a new engine, follow the [upstream snapshot procedure](upstream-update.md) and run differential and engine-switch tests with that engine. Review actual UI and provider changes separately.

## Individual checks

Install dependencies with `npm ci` before running individual checks.

| Command | Coverage |
|---|---|
| `npm run check` | Type checks, verifies and rebuilds the vendored runtime, builds the extension and CLI, and runs the regression suite |
| `npm run test:package` | Packs the release, installs it in isolation, verifies bundled upstream sources, rebuilds them, and exercises image handling and the pi loader |
| `npm run test:resume -- 1.12.0` | Installs the DCP tarball, tests automatic and manual image compaction on pi 1.12.0, and checks resume and DSH migration from released DCP 0.2.2b3 sessions. Pass another exact version to check a candidate upgrade |
| `npm run test:dsh-backend` | Installs the released DSH 0.4.0-rc.1 JSONL backend in isolation and checks listing, history, and Pi round trips with a retained image in both encodings |
| `npm run vendor:verify -- /path/to/deepseek-harness` | Compares the vendored source closure byte for byte with the matching upstream checkout and dependencies |

The normal regression suite covers DSH pressure and overflow policy, Esc cancellation, signed thinking and tool schemas, summary model selection, journal replay, native checkpoints, attachment handling, and a native DSH checkpoint import. To rerun the image migration and upstream differential tests after a build, use:

```bash
node --import tsx --test test/images-convert.test.ts test/differential.test.ts
```

Run `npm run compat -- --pi 1.12.0 --dsh 0.4.0-rc.1` for the release default. The 0.4.0-alpha.1 engine remains selectable but is outside the direct export list. Test small-window defaults and explicit overrides, reasoning effort on the current model, and the absence of pressure pre-pruning alongside the upstream differential tests.

The resume test installs the built npm tarball in a temporary directory and loads its extension in the candidate pi SDK. It exercises automatic compaction and pi's manual compaction path with a retained PNG. Both paths must save a native compaction checkpoint and image assets, continue with the summary and retained image, and preserve them when the session is reopened. A separate two-turn fixture ends with an assistant reply. Each 0.4 engine replaces all answered history, Pi records a self-retaining checkpoint, and 0.3.0-rc.1 reopens it. Both the native and journal-only forms must survive offline migration and continued work in DSH.

Run `node --import tsx --test test/migration.test.ts` on Windows or Linux to test explicit destination selection, read-only planning, stale plans, duplicate IDs, encoding conflicts, and opt-in recovery of Pi entries. The GitHub Actions matrix runs this test on both hosts. For desktop release checks, also open a synthetic imported session in the target app and verify its history.

Engine-switch tests verify history replay and the next checkpoint in all twenty directions across five engines, using both native and journal-only checkpoints. The settings suite checks that explicit `latest` and a pin on the current version persist separately over a global pin. History tests cover two checkpoints, sibling exclusion, journal previews, pagination and omitted blocks. Migration fixtures cover rewind and SQLite detection. Settings tests cover workspace precedence, user defaults, scope resets, and cancelled changes.

The reverse workflow test probes configured and missing local stores, lists a Zstandard session from a custom store, and imports it into a different Pi workspace. It uses Pi's own session manager to open the history and confirm that the default picker lists it from the chosen workspace.

The test also generates a native pi checkpoint and a separate snapshot cut at the DCP journal commit using an earlier DCP release. On the candidate pi it checks that the next provider request contains the old summary, a retained message and the new user request. It disables fresh summarization during replay so a lost checkpoint fails the test. It runs the CLI in both directions, checking for inactive branch leakage, native context edits, archive fidelity and continued work after adding a message in DSH.

The baseline bundle comes from Git commit `1f43099c0273a3edcbe5353a4aaf32884efd1fc9`. The candidate pi package is installed from npm into a temporary directory. If a shallow clone lacks the baseline, fetch the `v0.2.2-b3` tag before running the test. Other builds and the unit suite can run without that Git history.

On Windows, run `npm ci` and `npm run test:resume -- 1.12.0` in a native terminal with Windows Node.js and Git for Windows available on `PATH`. Both platforms use stubbed provider responses to verify session behavior. Summary quality with a live model is outside the test's scope.

## Observation: task corrections carry over after compaction

**Status: observe over time.** In a November 2026 zup session, the user clarified that a specific prompt-enhancement workflow took a reference image and used I2I. The checkpoint restated that choice as a general preference. The reported symptom was that later workflow designs also used I2I, including when the new task called for a fresh image from text. How often this occurs in normal long-running sessions remains open.

In a controlled replay, DeepSeek Flash planned a separate poster workflow whose form had exactly three text fields. Each condition ran eight times. Both checkpoint variants also preserved the reference-image input when resuming the original enhancer in all eight trials.

| Behavior on the new task | Recorded wording | Correction scoped to the original workflow | No checkpoint |
|---|---:|---:|---:|
| Added a required reference image | 5/8 | 1/8 | 0/8 |
| Included I2I in the processing steps | 7/8 | 6/8 | 0/8 |

Explicit scope reduced the extra input requirement in this fixture. I2I routing persisted in six of eight scoped trials. Keep the scope rule in the experiment and retain the existing default summary behavior while collecting more cases. For future reports, record the DCP and DSH versions, model, compaction trigger, a redacted correction with its original task, and what the subsequent plan actually did. Check both required inputs and processing steps.

The optional harness uses Pi's configured credentials and sends a de-identified fixture. Run `node --import tsx scripts/test-correction-scope.ts deepseek deepseek-flash 8 text-form` to reproduce the fixed-form test. Use `checkpoint` for the less constrained poster request or `summaries` for two successive compactions before continuation. The harness prints the checkpoints or workflow plans as JSON for review.
