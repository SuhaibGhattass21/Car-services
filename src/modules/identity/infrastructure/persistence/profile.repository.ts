import type { DataSource } from 'typeorm'
import type { Me, SessionProfilePort } from '../../application/ports/read-me.port'

export class SessionProfileRepository implements SessionProfilePort {
  constructor(private readonly db: DataSource) {}
  async read(a: { session: string; principal: string }): Promise<Me | null> {
    const s = await this.db.query(
      `select expires_at from session_record where id=$1 AND revoked_at IS NULL AND expires_at>now()`,
      [a.session],
    )
    if (!s[0]) return null
    // Only roles that are active today count. Customers have no staff roles.
    const roles = await this.db.query(
      `select distinct r.code, r.id from staff st
 join staff_role sr ON sr.staff=st.id AND sr.starts<=now() AND (sr.ends IS NULL OR sr.ends>now())
 join role r ON r.id=sr.role AND r.active
 where st.actor=$1 order by r.code`,
      [a.principal],
    )
    const ids = roles.map((r: { id: string }) => r.id)
    const grants = ids.length
      ? await this.db.query(
          `select distinct operation from grant_rule where active AND role = ANY($1::uuid[]) order by operation`,
          [ids],
        )
      : []
    return {
      actor_id: a.principal,
      roles: roles.map((r: { code: string }) => r.code),
      permissions: grants.map((g: { operation: string }) => g.operation),
      expires_at: new Date(s[0].expires_at).toISOString(),
    }
  }
}
