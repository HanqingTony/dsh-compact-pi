# dsh-compact-pi (dcp)

An installable pi extension hosting **unmodified DeepSeek Harness compaction plugins in real Cordis**. DCP adapts a defined common subset of pi and DSH; its source updater copies upstream files without rewriting imports or patching the compression algorithm.

Tested with pi 1.5.2 and 1.6.1. Node.js must satisfy `^24.22.3 || >=26.13.1`. DCP **0.2.3b6** uses DeepSeek Harness **0.2.3-alpha.2**. `/dcp-status` shows both versions and the upstream commit recorded in [vendor/manifest.json](vendor/manifest.json). The Git tag and npm version use the SemVer spelling `0.2.3-b6`. The source snapshot is included in the package.

## Install and use

Install from the [Pi package catalog](https://pi.dev/packages/dsh-compact-pi) via npm:

```bash
pi install npm:dsh-compact-pi@latest
```

The explicit tag selects the currently published prerelease. To pin the GitHub release, use:

```bash
pi install git:github.com/HanqingTony/dsh-compact-pi@v0.2.3-b6
```

Restart pi or `/reload`, then `/dcp-status`. The Git tag pins this release. To follow future releases on the default branch, use `pi install git:github.com/HanqingTony/dsh-compact-pi`. Before switching from a local DCP installation, use `pi list` and `pi remove <old-source>` to remove the old package entry and avoid loading DCP twice. To install a development checkout, use `pi install /absolute/path/to/dsh-compact-pi`. For one run:

```bash
pi --no-extensions -e /absolute/path/to/dsh-compact-pi/dist/index.js
```

| Command | Behavior |
|---|---|
| `/dcp-status` | Loaded versions, policy budgets and compatibility scope |
| `/dcp-summary-model` | Choose the project default DCP summary model from available pi models |
| `/dcp-summary-model reset` | Restore automatic selection for the project default |
| `/dcp-compact` | Manual upstream `compactNow()` through pi's compaction controller; idle only, no arguments |
| `/compact` | Pi's standard command intercepted by DCP; use while idle, without instructions |

Automatic pressure checks use DSH's `agent/pre-step` listener. Overflow decisions and budgets belong to DSH's `agent/request-error` listener. Manual compaction uses DSH's `compactNow()`, including its persistence checkpoint. DCP does not add manual pre-pruning, an emergency pressure fallback, a fixed 8K summary cap, or adaptive headroom.

Do not load bcp/bcp-lean or another context-rewriting extension alongside DCP. The project configuration in this checkout disables those packages locally.

## Updating an existing installation

In pi 1.5.2, `pi update` alone updates **pi itself**. Use `pi update --extensions` to update installed packages, or `pi update <source>` to update one package.

| Installed source | Update behavior |
|---|---|
| `git:github.com/HanqingTony/dsh-compact-pi@v0.2.3-b6` | Stays on this tag until you install a different tag |
| `git:github.com/HanqingTony/dsh-compact-pi` | Follows the default branch (`main`), including changes between tagged releases |
| Local checkout | Uses local files; pi does not fetch a new release for that path |

To upgrade a pinned 0.2.2 installation, install the new tag on the machine where pi runs.

```bash
pi install git:github.com/HanqingTony/dsh-compact-pi@v0.2.3-b6
```

To follow `main` instead, replace the pinned source once, then update packages as needed:

```bash
pi install git:github.com/HanqingTony/dsh-compact-pi
pi update --extensions
# Or update only DCP:
pi update git:github.com/HanqingTony/dsh-compact-pi
```

After changing or updating the installed package, restart pi or run `/reload` while idle, then `/dcp-status` to verify the loaded version. Updating files on disk does not replace code already loaded by a running session. Keep only one DCP source in `pi list`; remove a previous local registration with `pi remove <old-source>` when switching to GitHub. Global and project-local package settings can both load extensions, so check both if commands or handlers appear twice.

See [CHANGELOG.md](CHANGELOG.md) for fixes in each build and [the publishing guide](docs/publishing.md) for maintainer release steps.

## Compatibility scope

The supported comparison scenario is a **fixed physical model, text, user/tool-result images and ordinary tool messages, and no user input during compaction**. Submitted input is rejected with a retry-later notice rather than queued by DCP. PNG/JPEG/WebP/GIF images participate in upstream summarization and image offloading. General file attachments, assistant image output and virtual routing remain outside this scope: DCP preserves the original context and explicitly reports the unsupported capability. It never silently replaces DSH with pi's default summarizer.

Pi retains its own session format, branches, names, labels and extension state. DCP records request changes through `pi.appendEntry` before using them; at a safe boundary it also emits native `context_edit`/`compaction` entries. Pi is the sole writer of that session file. Existing `dcp`/`zcp` checkpoint records remain readable.

The adapter compares the finalized model-visible context, not original streaming timings or byte-identical provider payloads. Pi's native manual-compaction admission check still runs before the extension hook. Advanced routing, general file-attachment offload, input queuing and exact provider cache behavior are not emulated. See the precise contract in [docs/compatibility.md](docs/compatibility.md).

## Ctrl+O diagnostics

Expand a `[compaction]` card with `Ctrl+O`. Its display identifies DCP, pi native, or another extension. New DCP cards show plugin/DSH version, trigger, summary model, token estimates, message counts, summary/prune/image-offload counts and duration. The renderer adds this information only to the display, not to the saved summary or model context. Historical records without these fields are identified as historical rather than attributed to the currently loaded version.

## Images

User images and tool screenshots no longer disable compaction. The unmodified DSH local attachment backend validates and normalizes them into durable references; the summary request reads those references as real images. Images in the retained tail remain available. Text pruning preserves accompanying pictures.

The unmodified `compaction-image-offload` plugin handles image-count/encoded-byte admission failures in both the main request and summary request. It omits the oldest image occurrences and records permanent `image/offload` decisions. Placeholders name the attachment and its normalized read-only path. The decision survives cancellation after commit, restart and native pi context edits; a later read can introduce a fresh image occurrence.

The compatibility adapter uses pi's declared `inputLimits.images.maxPerRequest` / `maxPerMessage`; absent a request count limit it uses the upstream pi-ai default of 50, with a 20 MiB base64-image budget. Summary request versions follow the upstream 4-megapixel / 1 MiB defaults, further constrained by pi's declared resize dimensions/byte cap. Unstructured remote provider errors are not guessed into image-offload counts. A text-only summary model is rejected when its selected prefix still contains retained images.

The upstream pi-ai adapter does not declare exact image-token pricing. DCP likewise uses upstream attachment-reference heuristics and provider usage anchors; it never charges the base64 string as text tokens. Before a usable provider sample, this can underestimate visual pressure.

For persistent pi sessions, normalized objects live under `.dcp-assets/` beside the session file; in-memory sessions use the configured pi agent directory (default `~/.pi/agent`). The backend writes its request cache under that same attachment home. Keep those objects if you need the read-only recovery paths. No automatic asset garbage collection is provided. `sharp` is a production dependency and uses its platform-specific native binaries.

`dcp-session pi2dsh` writes valid attachment references to `DSH_HOME` (default `~/.dsh`) and keeps the byte-exact pi archive. Foreign DSH imports read that same attachment store and replay offloads before embedding retained images into pi; missing assets fail explicitly. The legacy synchronous core codec has no automatic attachment resolution; use the CLI for image sessions.

## Configuration

Use `/dcp-summary-model` while pi is idle to see the current default and pick a model. The command saves `summarizationProvider` and `summarizationModel` in the project's `.pi/dcp.json` and reloads pi. The active conversation model continues to handle the conversation. Choose **Auto** or run `/dcp-summary-model reset` to let DSH prefer the last model that answered, then the current request model. Exact `modelPolicies` overrides take precedence and are preserved when changing or resetting the project default. `/dcp-status` shows the default and whether such overrides exist.

Optional `.pi/dcp.json`:

```json
{
  "policy": {
    "thresholdRatio": 0.8,
    "retainRatio": 0.16,
    "compactionRetries": 1,
    "maxOverflowRetries": 1
  },
  "audit": true
}
```

`policy` is passed to upstream without extra DCP policy defaults. DSH's default headroom is **65,536** tokens, and omitted `maxTokens` inherits headroom. These are output upper bounds, not target summary lengths. Exact `modelPolicies`, paired summarization model/provider overrides, and `retainTokens` instead of `retainRatio` use upstream validation. `auto: false` leaves only manual compaction enabled. `.pi/zcp.json` is accepted if the new filename is absent.

Small-window models need an explicit policy that fits their model budget. For example, for a 32K context model reserving 8K output:

```json
{
  "policy": {
    "headroomTokens": 2048,
    "maxTokens": 4096,
    "retainTokens": 4096
  }
}
```

Retention settings apply to automatic pressure. Manual compaction follows upstream's zero-retention-budget selection, preserving only the last balanced tail. `audit: false` omits detailed DSH events but retains checkpoint replay/provenance. Reload after configuration changes.

### Custom compaction prompt

Set the optional top-level `summaryPrompt` in the project's `.pi/dcp.json`. For a user-wide default, set it in `~/.pi/agent/dcp.json` or `$PI_CODING_AGENT_DIR/dcp.json`. A project setting takes precedence, including an explicit `native` mode. For example, to keep the upstream summary structure and add guidance about decision scope:

```json
{
  "summaryPrompt": {
    "mode": "append",
    "text": "Record factual information needed to resume work. For each decision, include the task, circumstances and scope in which it applies."
  }
}
```

| Mode | Instruction sent to the summary model |
| --- | --- |
| `native` | Uses the upstream DSH instruction. This is the default when neither configuration defines `summaryPrompt`. Specify only `"mode": "native"`. |
| `override` | Replaces the entire upstream summary instruction with `text`. Include any required structure and output rules in your text. |
| `append` | Adds `text` after the upstream summary instruction, separated by a blank line. |

`override` and `append` require non-empty text. The setting applies to new DCP summaries in both manual and automatic compaction. The conversation's system prompt, replayed messages and checkpoint framing stay the same. Run `/reload` while idle and check the active mode with `/dcp-status`.

## Updating upstream

```bash
npm ci
npm run vendor:dsh -- /path/to/deepseek-harness
npm run vendor:verify -- /path/to/deepseek-harness
npm run check
npm run test:package
```

The updater traverses **source** imports, copies the required TS/JS and dependency files byte-for-byte into `vendor/dsh-source/`, records import resolutions and SHA-256 hashes, and builds from that local copy. It does not use DSH's `lib/` artifacts and does not modify source imports. Normal builds verify the copied files and rebuild the kernel without consulting the upstream checkout.

The pi compatibility layer lives in `src/dsh/engine.ts`, `src/dsh/llm.ts`, `src/dsh/sync.ts` and `src/bridge.ts`. It supplies model I/O, maps pi operations to Cordis events and translates persisted projections. Compatible upstream changes require no compression-source edits. A changed service/export contract can still require adapter/resolver updates; failed checks must be resolved before shipping. Details: [docs/upstream-update.md](docs/upstream-update.md).

## Validation and packaging

```bash
npm run check          # strict typecheck, source rebuild, tests and real pi SDK integration
npm run test:package   # package, isolated install, copied-source rebuild, pi install/load
```

Differential tests compare the adapter with direct upstream Cordis plugin execution: summary input/budget, logical selected spans, prune/replace events, final surfaces, no-op/failure results, flush checkpoints and retry decisions. Runtime IDs/timestamps and host-specific seed offsets are excluded. Other tests cover real TypeBox tool schemas, usage pricing, durability, branches, Ctrl+O, cancellation, scope rejection and input rejection. Provider replies are deterministic stubs; paid live-model fidelity benchmarks are not implied.

The distributable is `dsh-compact-pi-0.2.3-b6.tgz`. It can be installed with `npm install ./dsh-compact-pi-0.2.3-b6.tgz`, followed by `pi install /absolute/path/to/node_modules/dsh-compact-pi`. It contains the copied source closure and built extension.

See [testing](docs/testing.md), [publishing](docs/publishing.md), and [release notes](CHANGELOG.md).

## Session conversion

See [usage and troubleshooting](docs/help.md) for configuration examples, migration steps and recovery checks. Run `dcp-session --help` for the CLI synopsis.

Run `dcp-session migrate` or invoke the [dcp-migrate-to-dsh skill](skills/dcp-migrate-to-dsh/SKILL.md) for a guided portable export or an import to a confirmed Windows Desktop, Linux desktop client, Web, or TUI backend. The preview shows the host, output, and attachment paths before apply.

For DSH → Pi, ask Pi to import a DSH session or use the [dcp-import-from-dsh skill](skills/dcp-import-from-dsh/SKILL.md). It uses `dcp-session import-dsh` to check local backends, list sessions, confirm the Pi workspace and output, and verify that Pi can list and open the result. See [the backend configuration example](docs/help.md#import-from-dsh-into-pi).

```bash
dcp-session dsh2pi old.dsh.jsonl imported.pi.jsonl
pi --session imported.pi.jsonl
dcp-session pi2dsh session.pi.jsonl exported.dsh.jsonl
dcp-session pi2dsh-import session.pi.jsonl
dcp --session old.dsh.jsonl
```

`pi2dsh-import` adds a session to the DSH 0.2.3-alpha.2 V4 store and reports its resume ID. The packaged [dcp-migrate-to-dsh skill](skills/dcp-migrate-to-dsh/SKILL.md) can run the import from Pi or a DSH host with the converter. See [session migration help](docs/help.md#move-a-session-between-pi-and-dsh) for custom roots and skill installation.

The converter uses the DSH session format of the pinned upstream snapshot in `vendor/manifest.json`. Its pi-to-DSH export gives DSH the active branch after native context edits, compaction and DCP journal replay. The export also archives the original pi entries, including other branches and metadata, in ignorable `plugin:dcp/pi-header` and `plugin:dcp/pi-entry` records.

Importing an unchanged export restores the original pi entries. For a native DSH session, or an export whose context has since changed in DSH, the converter imports the live DSH context as a new linear pi session. Keep the source files if you want access to the original branch tree, plugin state or full event history. Pass a separate output path. Reading compressed DSH logs requires the `zstd` command.

`npm run test:resume -- <pi-version>` checks both directions through the CLI, including resuming in pi after adding a message in DSH. The full test suite also exercises a checkpoint created by the upstream DSH engine and retained or offloaded image attachments.

If an old v0.1 core codec patch is installed, export needed sessions and restore it with `node scripts/patch-pi.mjs --restore` before using the normal extension. See [migration details](docs/native-session-codec.md).

## License

MIT. Upstream licenses and source provenance are in `vendor/LICENSE-DeepSeek`, `vendor/LICENSE-pi`, `vendor/THIRD-PARTY-NOTICES` and `vendor/manifest.json`.
