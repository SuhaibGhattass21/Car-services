import type { DataSource } from 'typeorm'
import type { CallbackWindowPort } from '../../application/ports/callback-window.port'
import { CALLBACK_DAYS, type CallbackWindow } from '../../domain/rules/callback-window.rules'

const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`

export class CallbackWindowRepository implements CallbackWindowPort {
  constructor(private readonly db: DataSource) {}
  async find(job: string, principal: string) {
    // The period starts at the verified return handover, or at closure when the vehicle was never in custody.
    const row = (
      await this.db.query(
        `select b.begins,${T('b.begins')} begins_at,${T(`(b.begins+make_interval(days=>$3))`)} ends_at,
 (b.begins IS NOT NULL AND now()>=b.begins AND now()<=b.begins+make_interval(days=>$3)) priority
 from job j join request r on r.id=j.request
 cross join lateral (select case when j.custody IS NULL then j.closed_at
   else (select max(h.verified_at) from handover h where h.job=j.id AND h.kind='return' AND h.state='verified') end begins) b
 where j.id=$1 AND j.owner=(select c.id from customer c join principal x on x.id=c.actor where x.id=$2 AND x.state='active')`,
        [job, principal, CALLBACK_DAYS],
      )
    )[0]
    if (!row) return null
    const out: CallbackWindow = { priority: row.priority === true }
    if (row.begins) {
      out.begins = row.begins_at
      out.ends = row.ends_at
    }
    return out
  }
}
