import { promises as fs } from 'node:fs'
import { parseArgs } from 'node:util'
import { resolvePiDestination } from './pi-destination.ts'
import {
  applyReverseMigration, listDshSessions, planReverseMigration, probeDshBackends,
  type ReverseOptions,
} from './reverse-migration.ts'

const help = `Usage:
  dcp-session import-dsh probe [--project <dir>]
  dcp-session import-dsh sessions [--project <dir>] <backend> [--cwd <source-project>] [--limit <n>] [--offset <n>]
  dcp-session import-dsh destination [--workspace <dir>] [--pi-home <dir>] [--session-dir <dir>]
  dcp-session import-dsh plan [--project <dir>] <backend> --id <session-id> --workspace <dir> --plan-file <file>
                              [--pi-home <dir>] [--session-dir <dir>] [--on-conflict copy]
  dcp-session import-dsh apply --plan-file <file> --confirm <code>

Backend: --backend <name> from probe, or --dsh-home <dir> [--session-root <dir>].
Use native paths on the host that runs Pi. Only apply writes a Pi session.
Confirm the selected workspace, session directory and exact output before apply.`

const string = { type: 'string' } as const
const backendOptions = { project: string, backend: string, 'dsh-home': string, 'session-root': string }
const destinationOptions = { workspace: string, 'pi-home': string, 'session-dir': string }
const print = (value: unknown) => console.log(JSON.stringify(value, null, 2))

export async function runReverseMigration([command, ...args]: string[]) {
  if (!command || command === '--help' || command === '-h') {
    console.log(help)
    return
  }
  if (command === 'probe') {
    const { values } = parseArgs({ args, options: { project: string } })
    print(await probeDshBackends(values.project ?? process.cwd()))
  } else if (command === 'sessions') {
    const { values } = parseArgs({ args, options: {
      ...backendOptions, cwd: string, limit: string, offset: string,
    } })
    print(await listDshSessions({
      project: values.project ?? process.cwd(),
      backend: values.backend, dshHome: values['dsh-home'], sessionRoot: values['session-root'],
      cwd: values.cwd, limit: values.limit === undefined ? undefined : Number(values.limit),
      offset: values.offset === undefined ? undefined : Number(values.offset),
    }))
  } else if (command === 'destination') {
    const { values } = parseArgs({ args, options: destinationOptions })
    const { workspace, piHome, sessionDir, sessionDirSource } = await resolvePiDestination({
      workspace: values.workspace ?? process.cwd(), piHome: values['pi-home'], sessionDir: values['session-dir'],
    })
    print({ workspace, piHome, sessionDir, sessionDirSource })
  } else if (command === 'plan') {
    const { values } = parseArgs({ args, options: {
      ...backendOptions, ...destinationOptions, id: string, 'plan-file': string, 'on-conflict': string,
    } })
    if (!values.id || !values.workspace || !values['plan-file'])
      throw new Error('Pass the selected --id, --workspace and a fresh --plan-file')
    const plan = await planReverseMigration({
      project: values.project ?? process.cwd(), backend: values.backend,
      dshHome: values['dsh-home'], sessionRoot: values['session-root'], id: values.id,
      workspace: values.workspace, piHome: values['pi-home'], sessionDir: values['session-dir'],
      onConflict: values['on-conflict'] as ReverseOptions['onConflict'],
    })
    await fs.writeFile(values['plan-file'], JSON.stringify(plan, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
    print(plan)
  } else if (command === 'apply') {
    const { values } = parseArgs({ args, options: { 'plan-file': string, confirm: string } })
    if (!values['plan-file'] || !values.confirm) throw new Error('Pass --plan-file and the approved --confirm code')
    print(await applyReverseMigration(JSON.parse(await fs.readFile(values['plan-file'], 'utf8')), values.confirm))
  } else {
    throw new Error(help)
  }
}
