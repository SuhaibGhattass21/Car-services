import { cursorKey, type SessionQuery } from '../domain/session-query'

export type SessionRow = {
  id: string
  device: string
  created_at: Date
  expires_at: Date
  mfa_at: Date | null
  mark: string
}
export interface SessionDirectory {
  /** Reads one extra row so the caller can tell whether another page exists. */
  read(q: SessionQuery): Promise<SessionRow[]>
}
/** Lists the caller's own active sessions. Token material is never selected. */
export class ListSessions {
  constructor(private readonly directory: SessionDirectory) {}
  async execute(q: SessionQuery) {
    const rows = await this.directory.read({ ...q, limit: q.limit + 1 })
    const page = rows.slice(0, q.limit),
      last = page.at(-1)
    const next_cursor =
      rows.length > page.length && last
        ? Buffer.from(JSON.stringify([cursorKey(q), last.mark, last.id])).toString('base64url')
        : undefined
    const items = page.map((r) => ({
      id: r.id,
      device: r.device,
      created_at: new Date(r.created_at).toISOString(),
      expires_at: new Date(r.expires_at).toISOString(),
      mfa_at: r.mfa_at ? new Date(r.mfa_at).toISOString() : undefined,
    }))
    return { items, next_cursor }
  }
}
