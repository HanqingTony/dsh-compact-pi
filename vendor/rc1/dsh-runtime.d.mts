import type { Context, Session as SessionSurface } from '../dsh-runtime.mjs'

export {
  Context, Service, LocalAttachmentStore, ImageOffloadPlugin, BasicCompactionEngine,
  ToolResultPruner, TokenMeter, SessionProjectionRegistry, resolveConfig,
  resolveTargetPolicy, resolveCompactSpec, LlmError, imageOffloadProjection,
} from '../dsh-runtime.mjs'

export class MemorySessionDataService { constructor(ctx: Context) }
export class ArraySessionData {
  constructor(log: { header: any; events: any[]; inheritedEventCount: number }, service: MemorySessionDataService)
}
export function buildSessionHeader(id: string, meta?: { cwd?: string }): any
export function checkSessionLog(id: string, header: any, seed: readonly any[] | undefined, inheritedEventCount: number | undefined, mode: 'snapshot' | 'detached'): {
  header: any; events: any[]; inheritedEventCount: number
}
export class SessionStore {
  constructor(ctx: Context)
  prepare(data: ArraySessionData, options: { mode: 'create' | 'restore' }): SessionSurface
  enter(session: SessionSurface): () => void
  announce(session: SessionSurface): void
}
export class Session {
  static fromData(data: ArraySessionData, options: { mode: 'create' | 'restore'; projections?: readonly any[] }): SessionSurface
}
