import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  ReclassifyOutcome,
  ReclassifyRefusal,
  ReclassifyPort,
} from '../../application/ports/reclassify-job.port'

const stop = (outcome: ReclassifyRefusal) =>
  new Stop<ReclassifyOutcome>({ outcome } as ReclassifyOutcome)
// $1 all, $2 department, $3 assigned, $4 caller's principal. Same reach as the job list.
const REACH = `($1::boolean OR j.coordinator=(select id from staff where actor=$4) OR exists(select 1 from task t
 left join work_order w on w.id=t.work
 where (t.job=j.id OR w.job=j.id OR t.request=j.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`

export class ReclassifyRepository implements ReclassifyPort {
  constructor(private readonly db: DataSource) {}
  reclassify(i: Parameters<ReclassifyPort['reclassify']>[0]) {
    const scope = 'post_jobs_id_reclassify',
      v = i.value
    return stopping<ReclassifyOutcome>(this.db, async (m) => {
      const j = (
        await m.query(
          `select j.id,j.state,j.request from job j where j.id=$5 AND ${REACH} for update of j`,
          [i.reach.all, i.reach.department, i.reach.assigned, i.principal, i.job],
        )
      )[0]
      if (!j) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (['closed', 'terminated'].includes(j.state)) throw stop('job_closed')
      const item = (
        await m.query(
          `select id,service,version from request_item where id=$1 AND request=$2 for update`,
          [v.item, j.request],
        )
      )[0]
      if (!item) throw stop('invalid_item')
      if (item.service === v.service) throw stop('same_service')
      const svc = await m.query(`select 1 from service where id=$1 AND active`, [v.service])
      if (svc.length === 0) throw stop('invalid_service')
      const dup = await m.query(`select 1 from request_item where request=$1 AND service=$2`, [
        j.request,
        v.service,
      ])
      if (dup.length > 0) throw stop('duplicate_service')
      const works = await m.query(`select id,state from work_order where item=$1 for update`, [item.id])
      if (works.some((w: { state: string }) => ['in_progress', 'completed'].includes(w.state)))
        throw stop('work_started')
      const quotes = (await m.query(
        `select q.id,q.state from quotation q where q.job=$1 AND exists(
 select 1 from quote_line l join work_order w on w.id=l.work where l.quote=q.id AND w.item=$2) for update of q`,
        [j.id, item.id],
      )) as { id: string; state: string }[]
      if (quotes.some((q) => ['approved', 'accepted'].includes(q.state))) throw stop('quote_locked')
      // Work that was only planned is cancelled, and stays on record.
      await m.query(
        `update work_order set state='cancelled',updated_at=now(),version=version+1 where item=$1 AND state IN ('pending','authorized')`,
        [item.id],
      )
      // Quotes under review go back for correction, and published ones are invalidated. Drafts are still being written.
      await m.query(
        `update quotation set state='draft',updated_at=now(),version=version+1 where id=any($1) AND state='review'`,
        [quotes.map((q) => q.id)],
      )
      await m.query(
        `update quotation set state='invalidated',updated_at=now(),version=version+1 where id=any($1) AND state='published'`,
        [quotes.map((q) => q.id)],
      )
      const [rows] = (await m.query(
        `update request_item set service=$2,updated_at=now(),version=version+1 where id=$1 returning version`,
        [item.id, v.service],
      )) as [{ version: number }[], number]
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,reason,correlation,occurred)
 values($1,$2,'job_reclassify','request_item',$3,$4,$5,$6,$7,now())`,
        [
          randomUUID(),
          i.principal,
          item.id,
          JSON.stringify({ service: item.service }),
          JSON.stringify({ service: v.service, job: j.id }),
          v.reason,
          i.correlation,
        ],
      )
      const affected = quotes.filter((q) => ['review', 'published'].includes(q.state)).map((q) => q.id)
      const receipt: Receipt = {
        id: item.id,
        version: rows[0].version,
        state: 'reclassified',
        correlation: i.correlation,
        related: [j.id, ...affected],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
