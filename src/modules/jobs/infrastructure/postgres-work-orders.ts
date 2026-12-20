import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../identity/application/roles'
import { claimKey, saveReceipt, Stop, stopping } from '../../identity/infrastructure/idempotent'
import type {
  WorkOrderCreator,
  WorkOrderOutcome,
  WorkOrderRefusal,
} from '../application/job-work-orders'

const stop = (outcome: WorkOrderRefusal) => new Stop<WorkOrderOutcome>({ outcome } as WorkOrderOutcome)
// $1 all, $2 department, $3 assigned, $4 caller's principal. Same reach as the job list.
const REACH = `($1::boolean OR j.coordinator=(select id from staff where actor=$4) OR exists(select 1 from task t
 left join work_order w on w.id=t.work
 where (t.job=j.id OR w.job=j.id OR t.request=j.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`

export class PostgresWorkOrders implements WorkOrderCreator {
  constructor(private readonly db: DataSource) {}
  create(i: Parameters<WorkOrderCreator['create']>[0]) {
    const scope = 'post_jobs_id_work_orders',
      v = i.value
    return stopping<WorkOrderOutcome>(this.db, async (m) => {
      const j = (
        await m.query(
          `select j.id,j.version,j.state,j.request from job j where j.id=$5 AND ${REACH} for update of j`,
          [i.reach.all, i.reach.department, i.reach.assigned, i.principal, i.job],
        )
      )[0]
      if (!j) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (j.version !== i.version) throw stop('stale')
      if (!['confirmed', 'active'].includes(j.state)) throw stop('job_not_open')
      const item = (
        await m.query(`select id from request_item where id=$1 AND request=$2 for update`, [
          v.item,
          j.request,
        ])
      )[0]
      if (!item) throw stop('invalid_item')
      const open = await m.query(
        `select 1 from work_order where item=$1 AND state<>'cancelled' limit 1`,
        [item.id],
      )
      if (open.length > 0) throw stop('work_exists')
      if (v.workshop) {
        const w = await m.query(`select 1 from provider where id=$1 AND active`, [v.workshop])
        if (w.length === 0) throw stop('invalid_workshop')
      }
      if (v.due && new Date(v.due).getTime() <= Date.now()) throw stop('invalid_due')
      const id = randomUUID()
      await m.query(
        `insert into work_order(id,ref,job,item,workshop,scope,due,state)
 values($1,$2,$3,$4,$5,$6,$7,'pending')`,
        [
          id,
          'WO-' + id.replace(/-/g, '').slice(0, 12).toUpperCase(),
          j.id,
          item.id,
          v.workshop ?? null,
          v.scope,
          v.due ?? null,
        ],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'work_order_create','work_order',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.principal,
          id,
          JSON.stringify({ job: j.id, item: item.id, state: 'pending' }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'pending',
        correlation: i.correlation,
        related: [j.id],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
