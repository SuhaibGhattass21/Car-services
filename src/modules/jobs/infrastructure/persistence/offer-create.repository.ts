import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  CreateOfferPort,
  CreateOfferOutcome,
  CreateOfferRefusal,
} from '../../application/ports/create-offer.port'

const stop = (outcome: CreateOfferRefusal) =>
  new Stop<CreateOfferOutcome>({ outcome } as CreateOfferOutcome)
// $1 all, $2 department, $3 assigned, $4 caller's principal.
const REACH = `($1::boolean OR r.creator=$4
 OR exists(select 1 from job c where c.request=r.id AND c.coordinator=(select id from staff where actor=$4))
 OR exists(select 1 from task t
 left join job j on j.id=t.job left join work_order w on w.id=t.work left join job jw on jw.id=w.job
 where r.id IN (t.request,j.request,jw.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`

export class OfferCreateRepository implements CreateOfferPort {
  constructor(private readonly db: DataSource) {}
  create(i: Parameters<CreateOfferPort['create']>[0]) {
    const scope = 'post_requests_id_offers'
    return stopping<CreateOfferOutcome>(this.db, async (m) => {
      const r = (
        await m.query(
          `select r.id,r.version,r.state from request r where r.id=$5 AND ${REACH} for update of r`,
          [i.reach.all, i.reach.department, i.reach.assigned, i.principal, i.request],
        )
      )[0]
      if (!r) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (r.version !== i.version) throw stop('stale')
      if (r.state !== 'fees') throw stop('wrong_state')
      const v = i.value
      if (v.deposit > v.fees) throw stop('invalid_deposit')
      const policy = (
        await m.query(`select 1 from policy where id=$1 AND state='approved'`, [v.policy])
      )[0]
      if (!policy) throw stop('invalid_policy')
      const ids = [...new Set(v.charges.flatMap((c) => (c.service ? [c.service] : [])))]
      if (ids.length > 0) {
        const n = (
          await m.query(`select count(*)::int n from service where id=any($1) AND active`, [ids])
        )[0].n
        if (n !== ids.length) throw stop('invalid_charges')
      }
      const me = (await m.query(`select id from staff where actor=$1`, [i.principal]))[0]
      if (!me) throw stop('not_found')
      const next = (
        await m.query(
          `select coalesce(max(revision),0)+1 n from fee_offer where request=$1 AND purpose=$2`,
          [r.id, v.purpose],
        )
      )[0].n as number
      // Only one unpublished proposal stays open for a purpose. The earlier one is replaced.
      const replaced = (
        await m.query(
          `update fee_offer set state='superseded',updated_at=now(),version=version+1
 where request=$1 AND purpose=$2 AND state IN ('draft','approved') returning id`,
          [r.id, v.purpose],
        )
      )[0] as { id: string }[]
      const id = randomUUID()
      await m.query(
        `insert into fee_offer(id,request,revision,purpose,distance_km,fees,deposit,policy,proposed_by,state)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,'draft')`,
        [id, r.id, next, v.purpose, v.distance_km ?? null, v.fees, v.deposit, v.policy, me.id],
      )
      for (const c of v.charges)
        await m.query(
          `insert into fee_component(id,offer,service,description,amount) values($1,$2,$3,$4,$5)`,
          [randomUUID(), id, c.service ?? null, c.description, c.amount],
        )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'fee_offer_create','fee_offer',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.principal,
          id,
          JSON.stringify({ request: r.id, revision: next, purpose: v.purpose, fees: v.fees }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'draft',
        correlation: i.correlation,
        related: [r.id, ...replaced.map((o) => o.id)],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
