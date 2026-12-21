import type { DataSource } from 'typeorm'
import type { RequestStatusPort, StatusParty } from '../../application/ports/request-status.port'

export class RequestStatusRepository implements RequestStatusPort {
  constructor(private readonly db: DataSource) {}
  async status(request: string, who: StatusParty) {
    // A guest has no account yet, so only a request with no owner is theirs, and only its initial offer is shown.
    const guest = 'guest' in who
    const r = (
      await this.db.query(
        `select r.id,r.ref,r.state,r.version,
 (select f.id from fee_offer f where f.request=r.id AND f.state IN ('published','accepted')
  AND (NOT $3::boolean OR f.purpose='initial') order by f.updated_at desc,f.id desc limit 1) offer_id
 from request r where r.id=$1 AND (
  ($3::boolean AND r.owner IS NULL)
  OR (NOT $3::boolean AND r.owner=(select c.id from customer c join principal p on p.id=c.actor where p.id=$2::uuid AND p.state='active')))`,
        [request, guest ? request : who.principal, guest],
      )
    )[0]
    if (!r) return null
    const { offer_id, ...rest } = r
    return offer_id ? { ...rest, offer_id } : rest
  }
}
