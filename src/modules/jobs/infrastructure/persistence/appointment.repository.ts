import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  AppointmentOutcome,
  AppointmentReach,
  AppointmentRefusal,
  AppointmentPort,
} from '../../application/ports/appointment.port'
import {
  MAX_AHEAD_DAYS,
  RESCHEDULE_CUTOFF_MINUTES,
  VISIT_MINUTES,
} from '../../domain/rules/appointment.rules'

const stop = (outcome: AppointmentRefusal) =>
  new Stop<AppointmentOutcome>({ outcome } as AppointmentOutcome)
const T = (c: string) => `to_char(a.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `a.id,a.version,a.request,a.method,a.location,a.assigned,a.capacity,a.reason,a.state,${T('requested')} requested,${T('confirmed')} confirmed,${T('created_at')} created_at,${T('updated_at')} updated_at`
const ME = `(select id from staff where actor=$4)`
const DEPT = `(select department from staff where actor=$4)`
// $1 all, $2 department, $3 assigned, $4 caller's principal, $5 acting as the owning customer.
// Staff reach an appointment when it is theirs, or sits on a request their department or they hold a task on.
const REACH = `(CASE WHEN $5::boolean THEN r.owner=(select id from customer where actor=$4)
 ELSE ($1::boolean OR a.assigned=${ME} OR exists(select 1 from task t
 left join job j on j.id=t.job left join work_order w on w.id=t.work left join job jw on jw.id=w.job
 where a.request IN (t.request,j.request,jw.request)
 AND (($2::boolean AND t.department=${DEPT}) OR ($3::boolean AND t.owner=${ME})))) END)`
const args = (r: AppointmentReach, self: string, byCustomer = false) => [
  r.all,
  r.department,
  r.assigned,
  self,
  byCustomer,
]
const shape = (r: Record<string, unknown>) => {
  for (const k of ['confirmed', 'assigned', 'reason']) if (r[k] === null) delete r[k]
  return r as never
}
type Who = Parameters<AppointmentPort['confirm']>[0]['who']
const OPEN = ['submitted', 'review', 'fees', 'held', 'confirmed']

export class AppointmentRepository implements AppointmentPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<AppointmentPort['list']>[0],
    f: Parameters<AppointmentPort['list']>[1],
    self: string,
    x: AppointmentReach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from appointment a join request r on r.id=a.request where ${REACH}
 AND ($6::uuid IS NULL OR a.request=$6) AND ($7::uuid IS NULL OR a.assigned=$7) AND ($8::text IS NULL OR a.state=$8)
 AND ($9::timestamptz IS NULL OR a.updated_at>$9)
 AND ($10::timestamptz IS NULL OR (a.updated_at,a.id)>($10,$11::uuid))
 ORDER BY a.updated_at,a.id LIMIT $12`,
      [
        ...args(x, self),
        f.request ?? null,
        f.assigned ?? null,
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, x: AppointmentReach) {
    const row = (
      await this.db.query(
        `select ${COLS} from appointment a join request r on r.id=a.request where a.id=$6 AND ${REACH}`,
        [...args(x, self), id],
      )
    )[0]
    return row ? shape(row) : null
  }
  /** Locks the appointment if the caller reaches it, then claims the key. */
  private async open(
    m: EntityManager,
    id: string,
    who: Who,
    scope: string,
    i: { key: string; requestHash: string },
  ) {
    const row = (
      await m.query(
        `select a.id,a.version,a.state,a.request,a.requested,a.confirmed,a.assigned,r.state req_state,r.id rid
 from appointment a join request r on r.id=a.request where a.id=$6 AND ${REACH} for update of a`,
        [...args(who.reach, who.principal, who.byCustomer), id],
      )
    )[0]
    if (!row) throw stop('not_found')
    await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
    return row
  }
  private async finish(
    m: EntityManager,
    scope: string,
    i: { key: string; id: string; correlation: string; who: Who },
    action: string,
    state: string,
    version: number,
    after: Record<string, unknown>,
  ): Promise<AppointmentOutcome> {
    await m.query(
      `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,$3,'appointment',$4,$5,$6,now())`,
      [randomUUID(), i.who.principal, action, i.id, JSON.stringify(after), i.correlation],
    )
    const receipt: Receipt = { id: i.id, version, state, correlation: i.correlation }
    await saveReceipt(m, scope, i.key, receipt)
    return { outcome: 'done', receipt }
  }
  confirm(i: Parameters<AppointmentPort['confirm']>[0]) {
    const scope = 'post_appointments_id_confirm',
      v = i.value
    return stopping<AppointmentOutcome>(this.db, async (m) => {
      const a = await this.open(m, i.id, i.who, scope, i)
      if (a.version !== i.version) throw stop('stale')
      if (!['requested', 'rescheduled'].includes(a.state)) throw stop('invalid_state')
      if (!OPEN.includes(a.req_state)) throw stop('request_closed')
      const at = new Date(v.confirmed).getTime()
      if (at <= Date.now()) throw stop('past')
      if (at > Date.now() + MAX_AHEAD_DAYS * 86400_000) throw stop('too_far')
      if (v.assigned) {
        const ok = (
          await m.query(
            `select
 exists(select 1 from staff where id=$1 AND active) person,
 exists(select 1 from shift where staff=$1 AND state IN ('planned','active')
   AND starts<=$2::timestamptz AND ends>=$2::timestamptz+($3::int*interval '1 minute')) onshift,
 exists(select 1 from leave_request where staff=$1 AND state='approved'
   AND starts<$2::timestamptz+($3::int*interval '1 minute') AND ends>$2::timestamptz) leave,
 exists(select 1 from appointment where assigned=$1 AND state='confirmed' AND id<>$4
   AND confirmed>$2::timestamptz-($3::int*interval '1 minute')
   AND confirmed<$2::timestamptz+($3::int*interval '1 minute')) booked`,
            [v.assigned, v.confirmed, VISIT_MINUTES, i.id],
          )
        )[0]
        if (!ok.person) throw stop('no_staff')
        // Revalidated here, under the appointment lock, so two confirmations cannot book one person twice.
        await m.query(`select pg_advisory_xact_lock(hashtext($1))`, ['book:' + v.assigned])
        if (!ok.onshift || ok.leave || ok.booked) throw stop('no_capacity')
      }
      const [upd] = (await m.query(
        `update appointment set state='confirmed',confirmed=$2,assigned=$3,capacity='available',reason=NULL,updated_at=now(),version=version+1
 where id=$1 returning version`,
        [i.id, v.confirmed, v.assigned ?? null],
      )) as [{ version: number }[], number]
      return this.finish(m, scope, i, 'appointment_confirm', 'confirmed', upd[0].version, {
        confirmed: v.confirmed,
        assigned: v.assigned ?? null,
      })
    })
  }
  complete(i: Parameters<AppointmentPort['complete']>[0]) {
    const scope = 'post_appointments_id_complete'
    return stopping<AppointmentOutcome>(this.db, async (m) => {
      const a = await this.open(m, i.id, i.who, scope, i)
      if (a.version !== i.version) throw stop('stale')
      if (a.state !== 'confirmed') throw stop('invalid_state')
      if (new Date(a.confirmed).getTime() > Date.now()) throw stop('not_yet')
      const [upd] = (await m.query(
        `update appointment set state='completed',updated_at=now(),version=version+1 where id=$1 returning version`,
        [i.id],
      )) as [{ version: number }[], number]
      return this.finish(m, scope, i, 'appointment_complete', 'completed', upd[0].version, {})
    })
  }
  reschedule(i: Parameters<AppointmentPort['reschedule']>[0]) {
    const scope = 'post_appointments_id_reschedule',
      v = i.value
    return stopping<AppointmentOutcome>(this.db, async (m) => {
      const a = await this.open(m, i.id, i.who, scope, i)
      if (a.version !== i.version) throw stop('stale')
      if (a.state !== 'confirmed') throw stop('invalid_state')
      if (!OPEN.includes(a.req_state)) throw stop('request_closed')
      const at = new Date(v.requested).getTime()
      if (at <= Date.now()) throw stop('past')
      if (at > Date.now() + MAX_AHEAD_DAYS * 86400_000) throw stop('too_far')
      if (i.who.byCustomer) {
        // Self-service stops at dispatch or pickup, and shortly before the visit itself.
        const late = (
          await m.query(
            `select
 (exists(select 1 from job j where j.request=$1 AND (j.custody IS NOT NULL
   OR exists(select 1 from dispatch d where d.job=j.id AND d.state<>'cancelled')
   OR exists(select 1 from leg l where l.job=j.id AND l.state<>'cancelled')))) started,
 ($2::timestamptz < now()+($3::int*interval '1 minute')) near`,
            [a.request, a.confirmed, RESCHEDULE_CUTOFF_MINUTES],
          )
        )[0]
        if (late.started || late.near) throw stop('cutoff')
      }
      // The new time needs Operations to confirm again, and the earlier booking is released.
      const [upd] = (await m.query(
        `update appointment set state='rescheduled',requested=$2,confirmed=NULL,assigned=NULL,capacity='pending',reason=$3,updated_at=now(),version=version+1
 where id=$1 returning version`,
        [i.id, v.requested, v.reason],
      )) as [{ version: number }[], number]
      return this.finish(m, scope, i, 'appointment_reschedule', 'rescheduled', upd[0].version, {
        requested: v.requested,
        by: i.who.byCustomer ? 'customer' : 'staff',
      })
    })
  }
}
