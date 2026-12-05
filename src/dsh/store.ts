/** DSH session JSONL persistence (schema-compatible v4 rows). */

import { readFileSync } from 'node:fs'
import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import { promisify } from 'node:util'
import { zstdDecompress } from 'node:zlib'
import type { Session } from '../../vendor/dsh-runtime.mjs'
import {
  DSH_FORMAT_VERSION,
  type DshHeader,
  createSession,
  restoreSession,
} from './session.ts'

export interface DshFile {
  header: DshHeader
  events: any[]
}

export function isDshFileSync(file: string | undefined): boolean {
  if (!file) return false
  try {
    const first = readFileSync(file, 'utf8').split('\n', 1)[0]?.trim()
    if (!first) return false
    const header = JSON.parse(first)
    return (
      header?.type === 'session' &&
      Number(header.version) === DSH_FORMAT_VERSION
    )
  } catch {
    return false
  }
}

export function dshFileFor(
  piSessionFile: string | undefined,
): string | undefined {
  if (!piSessionFile) return undefined
  // Keep the DSH artifact in a hidden subdirectory: pi's session scanner treats
  // every *.jsonl file in the session directory as a pi session, so a sibling
  // .dsh.jsonl would be opened/resumed as a broken pi session.
  const dir = path.join(path.dirname(piSessionFile), '.dsh')
  const base = path.basename(piSessionFile).replace(/\.jsonl$/, '')
  return path.join(dir, `${base}.jsonl`)
}

const decompress = promisify(zstdDecompress)

export async function readDshFile(file: string): Promise<DshFile | undefined> {
  let bytes: Buffer
  try {
    bytes = await fs.readFile(file)
  } catch (error: any) {
    if (error?.code === 'ENOENT') return undefined
    throw error
  }
  return parseDshFile(file, bytes)
}

export async function parseDshFile(file: string, bytes: Buffer): Promise<DshFile | undefined> {
  const decoded = file.endsWith('.zstd')
    ? await decompress(bytes, { maxOutputLength: 512 * 1024 * 1024 })
    : bytes
  return parseDshText(file, decoded.toString('utf8'))
}

export function parseDshText(file: string, text: string): DshFile | undefined {
  const rows = text.split('\n').filter((line) => line.trim().length > 0)
  if (rows.length === 0) return undefined
  const headerRow = JSON.parse(rows[0])
  if (headerRow?.type !== 'session')
    throw new Error(`${file}: not a DSH session header`)
  if (headerRow.version !== DSH_FORMAT_VERSION)
    throw new Error(
      `${file}: unsupported DSH session version ${headerRow.version}`,
    )
  const header: DshHeader = {
    type: 'session',
    version: Number(headerRow.version ?? DSH_FORMAT_VERSION),
    id: String(headerRow.id),
    createdAt: Number(headerRow.createdAt ?? Date.now()),
    cwd: headerRow.cwd,
    parentSession: headerRow.parentSession,
    origin: headerRow.origin,
    inheritedEventCount: headerRow.inheritedEventCount,
    isSeeded: headerRow.isSeeded === true,
    delegationDepth: Number(headerRow.delegationDepth ?? 0),
    agentPreset: headerRow.agentPreset,
  }
  const events = rows.slice(1).map((row, index) => {
    const event = JSON.parse(row)
    if (!Array.isArray(event.sourceEventSeqs) || !event.sourceEventSeqs.some(Array.isArray))
      return event
    // DSH's native V4 backend packs consecutive source sequences as inclusive ranges.
    const sources: number[] = []
    for (const entry of event.sourceEventSeqs) {
      const [first, last] = Array.isArray(entry) ? entry : [entry, entry]
      if (event.seq !== index || (Array.isArray(entry) && entry.length !== 2) ||
          !Number.isSafeInteger(first) || !Number.isSafeInteger(last) ||
          first < 0 || last < first || last >= event.seq ||
          (sources.length && first <= sources.at(-1)!))
        throw new Error(`${file}: invalid source event range at sequence ${event.seq}`)
      for (let source = first; source <= last; source++) sources.push(source)
    }
    return { ...event, sourceEventSeqs: sources }
  })
  if (header.isSeeded && header.inheritedEventCount === undefined)
    header.inheritedEventCount = events.find(event => event.type === 'session/end-seed' && event.data?.inherited === true)?.seq
  return { header, events }
}

export async function writeDshFile(
  file: string,
  header: DshHeader,
  events: readonly any[],
): Promise<void> {
  const dir = path.dirname(file)
  await fs.mkdir(dir, { recursive: true })
  const body =
    [
      JSON.stringify(header),
      ...events.map((event) => JSON.stringify(event)),
    ].join('\n') + '\n'
  const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.tmp`)
  await fs.writeFile(tmp, body, 'utf8')
  await fs.rename(tmp, file)
}

export async function loadOrCreateSession(
  file: string | undefined,
  id: string,
  cwd?: string,
): Promise<{ session: Session; header: DshHeader; loaded: boolean }> {
  if (file) {
    try {
      const parsed = await readDshFile(file)
      if (parsed) {
        const session = restoreSession(parsed.header, parsed.events)
        return { session, header: parsed.header, loaded: true }
      }
    } catch (error) {
      // A malformed/foreign sidecar must not stop the host; start fresh and
      // let the caller surface the warning.
      console.warn(
        `[dcp] could not load ${file}: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }
  const { session, header } = createSession(id, cwd)
  return { session, header, loaded: false }
}
