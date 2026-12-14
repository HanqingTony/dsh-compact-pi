---
name: dcp-import-from-dsh
description: Import an existing DeepSeek Harness session into the local Pi session picker with a confirmed backend, session, and destination. Use for DSH-to-Pi session migration.
---

# Import a DSH session into Pi

Direct migration supports the JSONL versions in `docs/support.md`. Stop on a SQLite warning and ask for a confirmed JSONL location. Never pick a substitute store. For a rewind, explain that only its active branch will be imported before requesting approval.

Use `dcp-session import-dsh` for every step. If the command is unavailable, use `node <DCP-package-root>/dist/dcp-session.mjs import-dsh` from the installation that contains this skill. Run `--help` to see arguments. Run on the machine where the destination Pi runs and use that host's native paths. Use the directory where the user is working as the script's project or pass it explicitly with `--project`.

Ask one question and wait for the reply before proceeding. Use a host selection tool when available and include an option to enter a different answer. Otherwise ask in chat and wait. Show short choices in the user's language.

1. **Backend.** Run `probe`. If a single configured backend is available, use it unless the user names another. If none is configured, tell the user and offer the available suggestions plus a custom local DSH home. If a configured backend is unavailable or several are configured, report the result and ask which to use or what path to correct. Use `--backend <name>` or the explicit custom `--dsh-home <dir>` and, when supplied, `--session-root <dir>` in the following commands. These are local DSH data stores. Ask for local data paths if the user only knows a remote URL or desktop client name.
2. **Session.** Run `sessions` with that backend. Offer the returned sessions by project, date, and ID. Offer another page or a project filter when needed. Ask the user to choose an exact session. Pass that returned ID to `plan`.
3. **Destination.** Run `destination` for the current Pi workspace. Ask whether to import into that workspace or a different one. Show the actual Pi session directory alongside the workspace and offer a custom destination. If the user selects another workspace or uses a separate Pi profile or session directory, rerun `destination` with the applicable `--workspace`, `--pi-home` or `--session-dir`. Importing an old DSH project into the current Pi project is valid when the user chooses it.
4. **Approval.** Run `plan` with the selected backend and session, destination options and a fresh `--plan-file` in a temporary directory. On a duplicate, ask whether to stop or import a copy with a new ID. Use `--on-conflict copy` only if chosen. Show a short preview with the source, Pi workspace, and exact output path. If the plan contains a `contextNotice`, relay it before asking for approval so the user can see what survives conversion. Ask for approval to write. Only after that approval, run `apply --plan-file <file> --confirm <code>` using the plan's code. If the plan goes stale, show the new plan and ask again.

Report the receipt and tell the user which workspace to open in Pi. The script verifies both history and picker lookup. Include the exact `pi` resume arguments from the receipt if helpful. Keep raw plan JSON and session contents out of the conversation. Leave the new session idle.
