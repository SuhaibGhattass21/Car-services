import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import { blockersOf } from '../../domain/rules/request-conversion.rules'
import type {
  RequestConfirmPort,
  ConfirmRequestOutcome,
  ConfirmRequestRefusal,
} from '../../application/ports/confirm-request.port'

const stop = (outcome: ConfirmRequestRefusal) =>
  new Stop<ConfirmRequestOutcome>({ outcome } as ConfirmRequestOutcome)
// $1 all, $2 department, $3 assigned, $4 caller's principal.
const REACH = `($1::boolean OR r.creator=$4
 OR exists(select 1 from job c where c.request=r.id AND c.coordinator=(select id from staff where actor=$4))
 OR exists(select 1 from task t
 left join job j on j.id=t.job left join work_order w on w.id=t.work left join job jw on jw.id=w.job
 where r.id IN (t.request,j.request,jw.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`

export class RequestConfirmRepository implements RequestConfirmPort {
  constructor(private readonly db: DataSource) {}
  confirm(i: Parameters<RequestConfirmPort['confirm']>[0]) {
    const scope = 'post_requests_id_confirm'
    return stopping<ConfirmRequestOutcome>(this.db, async (m) => {
      // The request row lock serializes two conversions and a payment retry for the same request.
      const r = (
        await m.query(
          `select r.id,r.version,r.state,r.owner,r.vehicle,r.verified_at,r.verification
 from request r where r.id=$5 AND ${REACH} for update of r`,
          [i.reach.all, i.reach.department, i.reach.assigned, i.principal, i.request],
        )
      )[0]
      if (!r) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      // Retrying a request that already converted returns its job. A newer version is not stale for this.
      const existing = (
        await m.query(`select id,version,state from job where request=$1 limit 1`, [r.id])
      )[0]
      if (existing) {
        const items = await m.query(`select id from work_order where job=$1 order by created_at,id`, [
          existing.id,
        ])
        const receipt: Receipt = {
          id: existing.id,
          version: existing.version,
          state: existing.state,
          correlation: i.correlation,
          related: [r.id, ...items.map((w: { id: string }) => w.id)],
        }
        await saveReceipt(m, scope, i.key, receipt)
        return { outcome: 'done', receipt }
      }
      if (r.version !== i.version) throw stop('stale')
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
      const blockers = blockersOf({
        state: r.state,
        verified: r.verified_at !== null && r.verification !== 'pending',
        offer: offer ? { state: offer.state, deposit: Number(offer.deposit) } : null,
        verifiedPaid: Number(paid.total),
        items: items.length,
      })
      if (blockers.length > 0) throw new Stop<ConfirmRequestOutcome>({ outcome: 'blocked', blockers })
      const coordinator = (await m.query(`select id from staff where actor=$1`, [i.principal]))[0]
      const job = randomUUID()
      await m.query(
        `insert into job(id,ref,request,vehicle,owner,coordinator,initial_offer,state)
 values($1,$2,$3,$4,$5,$6,$7,'confirmed')`,
        [
          job,
          'J-' + job.replace(/-/g, '').slice(0, 12).toUpperCase(),
          r.id,
          r.vehicle,
          r.owner,
          coordinator.id,
          offer.id,
        ],
      )
      const works: string[] = []
      for (const it of items) {
        const w = randomUUID()
        works.push(w)
        await m.query(
          `insert into work_order(id,ref,job,item,scope,state) values($1,$2,$3,$4,$5,'pending')`,
          [w, 'W-' + w.replace(/-/g, '').slice(0, 12).toUpperCase(), job, it.id, it.name_en],
        )
      }
      const next = r.version + 1
      await m.query(`update request set state='confirmed',version=$2,updated_at=now() where id=$1`, [
        r.id,
        next,
      ])
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,correlation,occurred)
 values($1,$2,'request_confirm','request',$3,$4,$5,$6,now())`,
        [
          randomUUID(),
          i.principal,
          r.id,
          JSON.stringify({ state: r.state }),
          JSON.stringify({ state: 'confirmed', job, offer: offer.id, work_orders: works.length }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: job,
        version: 1,
        state: 'confirmed',
        correlation: i.correlation,
        related: [r.id, ...works],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
