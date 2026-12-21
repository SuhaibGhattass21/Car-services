import type { DataSource } from 'typeorm'
import type { SessionPort } from '../../application/ports/session.port'

export class SessionRepository implements SessionPort {
  constructor(private readonly db: DataSource) {}
  async find(digest: string) {
    // Checked on every request, so revoking a session or ending employment takes effect on the next call.
    const rows = await this.db.query(
      `select s.id session,p.id principal,p.kind,(s.mfa_at IS NOT NULL) mfa
 from session_record s join principal p ON p.id=s.actor
 left join staff st ON st.actor=p.id
 where s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>now() AND p.state='active'
 AND (p.kind='customer' OR (st.id IS NOT NULL AND st.active
  AND st.start_date <= (now() at time zone 'Africa/Cairo')::date
  AND (st.end_date IS NULL OR st.end_date >= (now() at time zone 'Africa/Cairo')::date)))`,
      [digest],
    )
    return rows[0] ?? null
  }
}
