import type { DataSource } from 'typeorm'
import type { RepresentationPort } from '../../application/ports/representation.port'

export class RepresentationRepository implements RepresentationPort {
  constructor(private readonly db: DataSource) {}
  list(p: Parameters<RepresentationPort['list']>[0], delegate: string) {
    // Only the delegate's own, unrevoked authorizations, and only while the owner's account is open.
    return this.db.query(
      `select r.id,r.request,r.pickup,r.collection,r.can_request,
 to_char(r.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') mark
 from representative r join customer c on c.id=r.owner join principal o on o.id=c.actor
 where r.delegate=$1 AND r.revoked_at IS NULL AND o.state='active'
 AND ($2::timestamptz IS NULL OR r.updated_at>$2)
 AND ($3::timestamptz IS NULL OR (r.updated_at,r.id)>($3,$4::uuid))
 ORDER BY r.updated_at,r.id LIMIT $5`,
      [delegate, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
  }
}
