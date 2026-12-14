import { randomUUID } from 'node:crypto'
import { createReadStream, promises as fs } from 'node:fs'
import { homedir, hostname } from 'node:os'
import path from 'node:path'
import { createZstdDecompress } from 'node:zlib'
import { loadConfig, type DshBackend } from '../config.ts'
import { convertDshSession, readPiSession, writePiSession } from './convert.ts'
import { assertJsonlRoot, DestinationConflict } from './import.ts'
import { absolute, digest, directory } from './migration.ts'
import { resolvePiDestination } from './pi-destination.ts'
import { DSH_FORMAT_VERSION } from './session.ts'
import { parseDshFile } from './store.ts'
import { archivedPi } from '../codec.ts'

interface BackendSelection {
  project: string
  backend?: string
  dshHome?: string
  sessionRoot?: string
}

async function checkBackend(name: string, backend: DshBackend, origin: 'config' | 'environment' | 'default' | 'custom') {
  const sessionRoot = backend.sessionRoot ?? path.join(backend.home, 'sessions')
  const details = { name, origin, home: backend.home, sessionRoot }
  try {
    const home = await directory(backend.home, 'DSH home')
    const root = await directory(sessionRoot, 'DSH session root')
    await assertJsonlRoot(root)
    await fs.access(home, fs.constants.R_OK | fs.constants.X_OK)
    await fs.access(root, fs.constants.R_OK | fs.constants.X_OK)
    return { ...details, home, sessionRoot: root, available: true as const }
  } catch (error) {
    return { ...details, available: false as const, reason: (error as Error).message }
  }
}

export async function probeDshBackends(project: string) {
  const { dshBackends = {} } = await loadConfig(await directory(project, 'Current project'))
  const recorded = await Promise.all(Object.entries(dshBackends).map(([name, backend]) => checkBackend(name, backend, 'config')))
  const defaultHome = path.join(homedir(), '.dsh')
  const suggestions = [
    ...(process.env.DSH_HOME ? [await checkBackend('environment', { home: path.resolve(process.env.DSH_HOME) }, 'environment')] : []),
    await checkBackend('default', { home: defaultHome }, 'default'),
  ]
  const backendKey = (backend: DshBackend) => JSON.stringify([backend.home, backend.sessionRoot])
  const seen = new Set(recorded.filter(backend => backend.available).map(backendKey))
  return {
    host: hostname(), platform: process.platform,
    status: recorded.length ? 'configured' : 'no-configured-backend', recorded,
    suggestions: suggestions.filter(backend => {
      const key = backendKey(backend)
      if (seen.has(key) || Object.hasOwn(dshBackends, backend.name)) return false
      seen.add(key)
      return true
    }),
  }
}

async function selectBackend(options: BackendSelection) {
  const { backend: name, dshHome, sessionRoot } = options
  let backend
  if (dshHome) {
    if (name) throw new Error('Choose a named backend or pass a custom DSH home')
    backend = await checkBackend('custom', {
      home: absolute(dshHome, 'DSH home'),
      sessionRoot: sessionRoot && absolute(sessionRoot, 'DSH session root'),
    }, 'custom')
  } else {
    if (!name || sessionRoot) throw new Error('Select --backend or pass --dsh-home with an optional --session-root')
    const { recorded, suggestions } = await probeDshBackends(options.project)
    backend = [...recorded, ...suggestions].find(value => value.name === name)
    if (!backend) throw new Error(`Unknown DSH backend: ${name}. Run probe and confirm a backend.`)
  }
  if (!backend.available) throw new Error(`DSH backend ${backend.name} is unavailable: ${backend.reason}`)
  return backend
}

async function readHeader(file: string) {
  const input = createReadStream(file)
  const decoder = file.endsWith('.zstd') ? createZstdDecompress() : undefined
  if (decoder) input.on('error', error => decoder.destroy(error))
  const stream = decoder ? input.pipe(decoder) : input
  try {
    let header = Buffer.alloc(0)
    for await (const chunk of stream) {
      const bytes = Buffer.from(chunk)
      const newline = bytes.indexOf(0x0a)
      const prefix = newline === -1 ? bytes : bytes.subarray(0, newline)
      if (header.length + prefix.length > 65536) throw new Error('DSH session header is too large')
      header = Buffer.concat([header, prefix])
      if (newline !== -1) return JSON.parse(header.toString('utf8'))
    }
    throw new Error('Missing DSH session header')
  } finally {
    stream.destroy()
    input.destroy()
  }
}

const logFilename = /^session(?:\.v([1-9]\d*))?\.jsonl(\.zstd)?$/

async function scanDshSessions(root: string) {
  const generations = new Map<string, { version: number; file: string; encodings: Set<boolean> }>()
  for await (const file of fs.glob('*/*/session*.jsonl{,.zstd}', { cwd: root })) {
    const match = logFilename.exec(path.basename(file))
    if (!match) continue
    const generation = Number(match[1] ?? 1)
    const folder = path.dirname(file)
    const latest = generations.get(folder)
    const encodings = latest?.encodings ?? new Set<boolean>()
    encodings.add(Boolean(match[2]))
    if (!latest || generation > latest.version) generations.set(folder, { version: generation, file, encodings })
  }
  const sessions = []
  const skipped = []
  for (const { file: relative, version, encodings } of generations.values()) {
    const file = path.join(root, relative)
    if (encodings.size > 1 || version !== DSH_FORMAT_VERSION) {
      skipped.push({ file, reason: encodings.size > 1 ? 'ambiguous encoding' : `unsupported generation v${version}` })
      continue
    }
    try {
      const realFile = await fs.realpath(file)
      if (realFile !== file) throw new Error('session log is a symlink')
      const header = await readHeader(file)
      if (header?.type !== 'session' || header.version !== DSH_FORMAT_VERSION ||
          typeof header.id !== 'string' || !header.id || !Number.isFinite(header.createdAt))
        throw new Error('invalid DSH v4 session header')
      const updated = (await fs.stat(file)).mtimeMs
      sessions.push({ id: header.id as string, cwd: header.cwd as string | undefined, createdAt: header.createdAt as number, updated, file })
    } catch (error) {
      skipped.push({ file, reason: (error as Error).message })
    }
  }
  sessions.sort((a, b) => b.updated - a.updated || a.id.localeCompare(b.id))
  const counts = new Map<string, number>()
  for (const session of sessions) counts.set(session.id, (counts.get(session.id) ?? 0) + 1)
  return {
    sessions: sessions.filter(session => counts.get(session.id) === 1),
    skipped: [...skipped, ...sessions.filter(session => counts.get(session.id)! > 1)
      .map(({ file }) => ({ file, reason: 'duplicate DSH session ID' }))],
  }
}

export async function listDshSessions(options: BackendSelection & { cwd?: string; limit?: number; offset?: number }) {
  const backend = await selectBackend(options)
  const { sessions, skipped } = await scanDshSessions(backend.sessionRoot)
  const selected = options.cwd ? sessions.filter(session => session.cwd === options.cwd) : sessions
  const offset = options.offset ?? 0
  const limit = options.limit ?? 20
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100)
    throw new Error('Use a non-negative offset and a limit between 1 and 100')
  return { backend, total: selected.length, skipped: skipped.length, offset, sessions: selected.slice(offset, offset + limit) }
}

export interface ReverseOptions extends BackendSelection {
  id: string
  workspace: string
  piHome?: string
  sessionDir?: string
  onConflict?: 'copy'
}

async function prepare(options: ReverseOptions, copyId?: string, expectedHash?: string) {
  if (!options.id) throw new Error('Confirm the DSH session ID')
  if (options.onConflict && options.onConflict !== 'copy') throw new Error('Use --on-conflict copy or choose another session')
  const backend = await selectBackend(options)
  const { sessions } = await scanDshSessions(backend.sessionRoot)
  const selected = sessions.find(session => session.id === options.id)
  if (!selected) throw new Error('The selected DSH session is no longer uniquely available. Refresh the list.')
  const raw = await fs.readFile(selected.file)
  const sha256 = digest(raw)
  if (expectedHash && expectedHash !== sha256)
    throw new Error('The source changed. Generate and confirm a new plan.')
  const dsh = await parseDshFile(selected.file, raw)
  if (!dsh || dsh.header.id !== selected.id) throw new Error('The selected DSH session changed')
  const contextNotice = dsh.header.origin === 'rewind'
    ? 'Rewound DSH session. Pi will receive only the active branch as a linear session. The parent remains in DSH.'
    : archivedPi(dsh.header, dsh.events) ? undefined
    : 'Pi will receive the active DSH context as a linear session. Earlier compacted history and DSH-specific state remain in the source.'
  const { sdk, ...destination } = await resolvePiDestination(options)
  const timestamp = new Date(selected.createdAt).toISOString().replace(/[:.]/g, '-')
  const outputFor = (id: string) => path.join(destination.sessionDir, `${timestamp}_${id}.jsonl`)
  const available = async (id: string) => {
    if (sdk.SessionManager.findById(destination.workspace, id, destination.sessionDir)) return false
    try {
      await fs.lstat(outputFor(id))
      return false
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true
      throw error
    }
  }
  let sessionId = selected.id
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(sessionId))
    throw new Error('Unsupported DSH session ID for Pi import')
  const conflict = !await available(sessionId)
  if (conflict) {
    if (options.onConflict !== 'copy') throw new DestinationConflict(`Pi already has session ${sessionId} at the selected destination; ask whether to import a copy with a new ID.`)
    sessionId = copyId ?? randomUUID()
    if (!/^[0-9a-f-]{36}$/i.test(sessionId) || sessionId === selected.id || !await available(sessionId))
      throw new DestinationConflict('The copy ID is unavailable. Generate and approve a new plan.')
  }
  const plan = {
    host: hostname(), platform: process.platform, backend, source: selected.file,
    sourceSessionId: selected.id, sourceCwd: selected.cwd, sha256, contextNotice,
    ...destination, output: outputFor(sessionId), sessionId, conflict,
  }
  return { sdk, dsh, plan }
}

export async function planReverseMigration(options: ReverseOptions) {
  const { plan } = await prepare(options)
  return { schema: 1, options, ...plan, confirmation: digest(JSON.stringify(plan)).slice(0, 12) }
}

type ReversePlan = Awaited<ReturnType<typeof planReverseMigration>>

export async function applyReverseMigration(saved: ReversePlan, confirmation: string) {
  if (saved.schema !== 1 || !confirmation || confirmation !== saved.confirmation)
    throw new Error('Apply requires the confirmation code from the approved plan')
  const { plan, sdk, dsh } = await prepare(saved.options, saved.sessionId, saved.sha256)
  if (digest(JSON.stringify(plan)).slice(0, 12) !== confirmation)
    throw new Error('The source or destination changed. Generate and confirm a new plan.')
  const { header, entries } = await convertDshSession(dsh, plan.backend.home)
  await fs.mkdir(plan.sessionDir, { recursive: true, mode: 0o700 })
  if (await fs.realpath(plan.sessionDir) !== plan.sessionDir)
    throw new Error('Pi session directory changed. Generate and confirm a new plan.')
  const stage = await fs.mkdtemp(path.join(plan.sessionDir, '.dcp-import-'))
  try {
    const staged = path.join(stage, 'session.jsonl')
    await writePiSession(staged, { ...header, id: plan.sessionId, cwd: plan.workspace }, entries)
    if (process.platform !== 'win32') await fs.chmod(staged, 0o600)
    const pi = await readPiSession(staged)
    const messages = sdk.SessionManager.open(staged, stage, plan.workspace).buildSessionProjection().messages.length
    if (pi.header.id !== plan.sessionId || pi.header.cwd !== plan.workspace || !messages)
      throw new Error('Converted history could not be opened by Pi')
    if (sdk.SessionManager.findById(plan.workspace, plan.sessionId, plan.sessionDir))
      throw new DestinationConflict('The destination session ID was taken after approval')
    await fs.link(staged, plan.output)
    const row = (await sdk.SessionManager.list(plan.workspace, plan.sessionDir))
      .find(item => item.id === plan.sessionId && path.resolve(item.path) === plan.output)
    if (!row?.messageCount)
      throw new Error(`Written to ${plan.output}, but Pi could not list the imported history`)
    return {
      status: 'verified', checks: ['pi-history', 'pi-session-list'], output: plan.output,
      workspace: plan.workspace, piHome: plan.piHome, sessionDir: plan.sessionDir, sessionId: plan.sessionId,
      messages: row.messageCount, resumeArgs: [...plan.launchArgs, '--session', plan.output],
    }
  } finally {
    await fs.rm(stage, { force: true, recursive: true })
  }
}
