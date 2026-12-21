import type { DataSource, EntityManager } from 'typeorm'
import type { RequestConversionPort } from '../../application/ports/request-conversion.port'
import { blockersOf, type ConversionFacts } from '../../domain/rules/request-conversion.rules'

export type ConversionRead = {
  facts: ConversionFacts
  offer: string | null
  items: { id: string; name_en: string }[]
}
/** Reads what the conversion gates look at. The caller holds the request row, so the facts cannot shift under it. */
export async function loadConversionFacts(
  m: Pick<EntityManager, 'query'>,
  r: { id: string; state: string; verified_at: Date | null; verification: string },
): Promise<ConversionRead> {
  const offer = (
    await m.query(
      `select f.id,f.state,f.deposit from fee_offer f
 where f.request=$1 AND f.purpose='initial' order by f.revision desc limit 1`,
      [r.id],
    )
  )[0]
  const paid = (
    await m.query(
      `select coalesce(sum(amount),0) total from payment where request=$1 AND state='verified'`,
      [r.id],
    )
  )[0]
  const items = await m.query(
    `select i.id,s.name_en from request_item i join service s on s.id=i.service
 where i.request=$1 order by i.created_at,i.id`,
    [r.id],
  )
  return {
    offer: offer?.id ?? null,
    items,
    facts: {
      state: r.state,
      verified: r.verified_at !== null && r.verification !== 'pending',
      offer: offer ? { state: offer.state, deposit: Number(offer.deposit) } : null,
      verifiedPaid: Number(paid.total),
      items: items.length,
    },
  }
}

// $1 all, $2 department, $3 assigned, $4 caller's principal.
const REACH = `($1::boolean OR r.creator=$4
 OR exists(select 1 from job c where c.request=r.id AND c.coordinator=(select id from staff where actor=$4))
 OR exists(select 1 from task t
 left join job j on j.id=t.job left join work_order w on w.id=t.work left join job jw on jw.id=w.job
 where r.id IN (t.request,j.request,jw.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`

export class RequestConversionRepository implements RequestConversionPort {
  constructor(private readonly db: DataSource) {}
  async read(request: string, principal: string, reach: Parameters<RequestConversionPort['read']>[2]) {
    const r = (
      await this.db.query(
        `select r.id,r.state,r.verified_at,r.verification from request r where r.id=$5 AND ${REACH}`,
        [reach.all, reach.department, reach.assigned, principal, request],
      )
    )[0]
    if (!r) return 'not_found' as const
    const job = (await this.db.query(`select id from job where request=$1 limit 1`, [r.id]))[0]
    // A request that already has a job has nothing left to wait for.
    if (job) return { id: r.id, state: r.state, job_id: job.id as string, blockers: [] }
    const { facts } = await loadConversionFacts(this.db, r)
    return { id: r.id, state: r.state, blockers: blockersOf(facts) }
  }
}
