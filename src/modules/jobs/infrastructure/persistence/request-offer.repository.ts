import type { DataSource } from 'typeorm'
import type { RequestOfferPort } from '../../application/ports/request-offer.port'

export class RequestOfferRepository implements RequestOfferPort {
  constructor(private readonly db: DataSource) {}
  async current(request: string, principal: string) {
    const mine = (
      await this.db.query(
        `select r.id from request r
 where r.id=$1 AND r.owner=(select c.id from customer c join principal p on p.id=c.actor where p.id=$2 AND p.state='active')`,
        [request, principal],
      )
    )[0]
    if (!mine) return 'no_request' as const
    // The newest published offer. Drafts and approved terms are not shown to the customer.
    const o = (
      await this.db.query(
        `select f.id,f.revision,f.purpose,f.fees,f.deposit,f.state from fee_offer f
 where f.request=$1 AND f.state='published' order by f.updated_at desc,f.id desc limit 1`,
        [request],
      )
    )[0]
    if (!o) return 'none' as const
    const comps = await this.db.query(
      `select service,description,amount from fee_component where offer=$1 order by created_at,id`,
      [o.id],
    )
    return {
      ...o,
      fees: Number(o.fees),
      deposit: Number(o.deposit),
      components: comps.map((c: Record<string, unknown>) => {
        if (c.service === null) delete c.service
        c.amount = Number(c.amount)
        return c as { service?: string; description: string; amount: number }
      }),
    }
  }
}
