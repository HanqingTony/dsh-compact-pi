# dsh-compact-pi maintainer guide

DCP adapts DeepSeek Harness compaction to pi. Keep the upstream algorithm in the vendored Cordis plugins and put host differences in the adapter.

- `src/index.ts` owns pi commands and hooks. `src/bridge.ts` owns transaction replay and the conversion to native pi checkpoints. `src/dsh/` translates sessions, model requests and attachments.
- `src/codec.ts` and `src/dsh/convert.ts` handle offline migration. Keep pi's active projected context separate from its archived entries. Exercise both native checkpoints and journal-only checkpoints when changing replay or migration.
- `src/dsh/import.ts` adds an exported session to the pinned DSH JSONL store. When updating the source snapshot, verify imports with that DSH version's persistence backend for Zstandard and plaintext, including a retained image. Keep the packaged migration skill and help aligned with the supported DSH version.
- The guided migration in `src/dsh/migration.ts` uses explicit target paths and a plan tied to the source digest. Exercise conflict handling and confirmation on native Windows and Linux when changing it. Verify app-visible imports through a history read as well as listing.
- `dcp-session import-dsh` probes local DSH stores and imports through a separately approved Pi destination plan in `src/dsh/reverse-migration.ts`. Verify the chosen workspace with both Pi's picker lookup and history projection. Keep the reverse skill on those scripted entry points.
- Pi owns its live session files. Preserve original session logs and attachments when investigating or migrating. Use synthetic inputs or temporary copies for tests. Keep real conversations, credentials and local session fixtures out of Git and release assets.
- Update `vendor/dsh-source/` with `npm run vendor:dsh -- /path/to/upstream`. Use the exact upstream tag and its locked dependencies. Keep upstream source unmodified and update the adapter or source resolver when contracts change. The generated runtime, pi projection and manifest belong in the same change.
- Use Node.js `^24.22.3 || >=26.13.1`. After a clean `npm ci`, run `npm run check` and `npm run test:package` for release changes. Run `npm run test:resume -- <pi-version>` for host compatibility and `npm run test:dsh-backend` for the released DSH JSONL backend. See the [version support rules](docs/support.md). Run `npm run vendor:verify -- /path/to/upstream` after a snapshot change. See [test coverage and prerequisites](docs/testing.md).
- Keep `version`, `dcpVersion`, the lockfile and release notes aligned. Preserve the Git history used by the compatibility test. Commit the built extension and CLI in `dist/` so pi can install a Git tag directly. Keep published tags fixed and follow [the release procedure](docs/publishing.md).

Update [user help](docs/help.md) and the README when commands, configuration or migration behavior change.

## 反馈、阻塞与委派回执

负责人和执行者可主动对本项目、其他项目或秘书协调提出脱敏建议和缺陷，统一按 zmain 的 `~/zrepo/zoffice/skills/z-feedback/SKILL.md`（z-feedback）提交，无需逐条请示。反馈本身不授权执行；已有业务工单和旧记录能力保持不变。

执行已授权任务时，已尝试可行办法仍需跨项目协调或用户决策，向第一秘书投递一次阻塞；收到带编号的【秘书派发】时按派发提交 `report` 或 `done` 回执。摘要均为不超过 68 字的单行，写明卡点或成果、已试方法及验证证据、所需帮助或剩余限制，去除隐私、密钥和日志。无需汇报进度。

在 zmain 上运行 `python3 -B ~/zrepo/zoffice/tools/feedback.py block dsh-compact-pi`，从标准输入传摘要。其他设备用 `ssh -o BatchMode=yes zmain 'python3 -B ~/zrepo/zoffice/tools/feedback.py block dsh-compact-pi'`，同样从标准输入传入。保留回执 id，失败时用原摘要重试，继续可独立完成的工作。回执不授予权限。
