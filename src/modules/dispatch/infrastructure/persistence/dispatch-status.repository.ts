import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  DispatchStatusOutcome,
  DispatchStatusPort,
  DispatchStatusRefusal,
} from '../../application/ports/dispatch-status.port'
import { TRANSITIONS } from '../../domain/rules/dispatch.rules'
import { DISPATCH_REACH } from './dispatch-read.repository'

const stop = (outcome: DispatchStatusRefusal) =>
  new Stop<DispatchStatusOutcome>({ outcome } as DispatchStatusOutcome)
/** A little slack for clocks that disagree. */
const SKEW_MS = 60_000
const COLUMN: Record<string, string> = {
  accept: 'accepted',
  arrive: 'arrived',
  finish: 'finished',
  fail: 'finished',
  cancel: 'finished',
}

export class DispatchStatusRepository implements DispatchStatusPort {
  constructor(private readonly db: DataSource) {}
  change(i: Parameters<DispatchStatusPort['change']>[0]) {
    const scope = 'post_dispatches_id_status',
      v = i.value,
      t = TRANSITIONS[v.event]
    return stopping<DispatchStatusOutcome>(this.db, async (m) => {
      const d = (
        await m.query(
          `select d.id,d.version,d.job,d.state,d.team,d.unit,d.assigned,d.accepted,d.arrived,
 exists(select 1 from job j where j.id=d.job AND ($1::boolean OR j.coordinator=(select id from staff where actor=$4) OR exists(select 1 from task t
  left join work_order w on w.id=t.work
  where (t.job=j.id OR w.job=j.id OR t.request=j.request)
  AND (($2::boolean AND t.department=(select department from staff where actor=$4))
   OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))) as by_job
 from dispatch d where d.id=$5 AND (${DISPATCH_REACH}) for update of d`,
          [i.reach.all, i.reach.department, i.reach.assigned, i.principal, i.id],
        )
      )[0]
      if (!d) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (d.version !== i.version) throw stop('stale')
      if (!t.from.includes(d.state)) throw stop('invalid_transition')
      // Someone who reaches the dispatch only as crew can move it along or report failure, not cancel it.
      if (v.event === 'cancel' && !d.by_job) throw stop('crew_cannot_cancel')
      const at = Date.parse(v.captured)
      const floor = Math.max(
        ...[d.assigned, d.accepted, d.arrived].filter(Boolean).map((x: Date) => x.getTime()),
      )
      if (at > Date.now() + SKEW_MS || at < floor) throw stop('invalid_capture')
      const col = COLUMN[v.event]
      await m.query(
        `update dispatch set state=$2,${col}=$3,reason=coalesce($4,reason),version=version+1,updated_at=now() where id=$1`,
        [d.id, t.to, v.captured, v.reason ?? null],
      )
      // Once the attempt is over, its team and unit can be sent out again.
      if (['completed', 'failed', 'cancelled'].includes(t.to)) {
        await m.query(
          `update team set status='available',version=version+1,updated_at=now() where id=$1 AND status='busy'`,
          [d.team],
        )
        if (d.unit)
          await m.query(
            `update fleet_unit set status='available',version=version+1,updated_at=now() where id=$1 AND status='busy'`,
            [d.unit],
          )
      }
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,$3,'dispatch',$4,$5,$6,$7,now())`,
        [
          randomUUID(),
          i.principal,
          'dispatch_' + v.event,
          d.id,
          JSON.stringify({ state: t.to, captured: v.captured }),
          v.reason ?? null,
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: d.id,
        version: d.version + 1,
        state: t.to,
        correlation: i.correlation,
        related: [d.job],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
