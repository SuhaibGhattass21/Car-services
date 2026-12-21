import { cursorKey, type SessionQuery } from '../../domain/rules/session-query.rules'
import { SessionDirectoryPort } from '../ports/list-sessions.port'
/** Lists the caller's own active sessions. Token material is never selected. */
export class ListSessions {
  constructor(private readonly directory: SessionDirectoryPort) {}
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
