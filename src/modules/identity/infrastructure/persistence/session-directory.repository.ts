import type { DataSource } from 'typeorm'
import type { SessionDirectoryPort } from '../../application/ports/list-sessions.port'
import type { SessionQuery } from '../../domain/rules/session-query.rules'

export class SessionDirectoryRepository implements SessionDirectoryPort {
  constructor(private readonly db: DataSource) {}
  read(q: SessionQuery) {
    // token_hash is deliberately not selected.
    return this.db.query(
      `select id,device,created_at,expires_at,mfa_at,
 to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') mark
 from session_record where actor=$1 AND revoked_at IS NULL AND expires_at>now()
 AND ($2::timestamptz IS NULL OR updated_at>$2)
 AND ($3::timestamptz IS NULL OR (updated_at,id)>($3,$4::uuid))
 ORDER BY updated_at,id LIMIT $5`,
      [q.principal, q.updated_after ?? null, q.after?.[0] ?? null, q.after?.[1] ?? null, q.limit],
    )
  }
}
