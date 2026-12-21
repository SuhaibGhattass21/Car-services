import type { DataSource } from 'typeorm'
import type { Authorizer, Scope } from '../../../../shared/authorizer'

export class AuthorizerRepository implements Authorizer {
  constructor(private readonly db: DataSource) {}
  async scopes(principal: string, operation: string): Promise<Scope[]> {
    // Checked on every call. A role that ended or was deactivated stops granting at once.
    const rows = await this.db.query(
      `select distinct g.scope from staff st
 join staff_role sr ON sr.staff=st.id AND sr.starts<=now() AND (sr.ends IS NULL OR sr.ends>now())
 join role r ON r.id=sr.role AND r.active
 join grant_rule g ON g.role=r.id AND g.active AND g.operation=$2
 where st.actor=$1 AND st.active`,
      [principal, operation],
    )
    return rows.map((r: { scope: Scope }) => r.scope)
  }
}
