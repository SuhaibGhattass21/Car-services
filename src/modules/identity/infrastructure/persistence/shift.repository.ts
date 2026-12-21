import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type { ShiftOutcome, Shifts } from '../../application/ports/shift.port'
import type { Receipt } from '../../../../shared/receipt'
import type { ShiftRecord } from '../../domain/rules/shift.rules'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'

const stop = (outcome: Exclude<ShiftOutcome['outcome'], 'done' | 'replay'>) =>
  new Stop<ShiftOutcome>({ outcome } as ShiftOutcome)
const ts = (c: string) => `to_char(s.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `s.id,s.version,s.staff,${ts('starts')} starts,${ts('ends')} ends,s.state,${ts('created_at')} created_at,${ts('updated_at')} updated_at`
// $1 all, $2 department, $3 direct reports, $4 own, $5 caller's principal.
const REACH = `($1::boolean
 OR ($2::boolean AND w.department=(select department from staff where actor=$5))
 OR ($3::boolean AND w.manager=(select id from staff where actor=$5))
 OR ($4::boolean AND w.actor=$5))`
const FROM = `shift s join staff w ON w.id=s.staff`
type Reach = Parameters<Shifts['list']>[3]
const args = (r: Reach, self: string) => [r.all, r.department, r.reports, r.own, self]

export class PostgresShifts implements Shifts {
  constructor(private readonly db: DataSource) {}
  list(p: Parameters<Shifts['list']>[0], f: Parameters<Shifts['list']>[1], self: string, r: Reach) {
    return this.db.query(
      `select ${COLS},${ts('updated_at')} mark from ${FROM} where ${REACH}
 AND ($6::uuid IS NULL OR s.staff=$6) AND ($7::text IS NULL OR s.state=$7)
 AND ($8::timestamptz IS NULL OR s.updated_at>$8)
 AND ($9::timestamptz IS NULL OR (s.updated_at,s.id)>($9,$10::uuid))
 ORDER BY s.updated_at,s.id LIMIT $11`,
      [
        ...args(r, self),
        f.staff ?? null,
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
  }
  async find(id: string, self: string, r: Reach): Promise<ShiftRecord | null> {
    return (
      (
        await this.db.query(`select ${COLS} from ${FROM} where s.id=$6 AND ${REACH}`, [
          ...args(r, self),
          id,
        ])
      )[0] ?? null
    )
  }
  private async lock(m: EntityManager, id: string) {
    return (
      await m.query(
        `select s.id,s.version,s.state,s.staff,s.starts,s.ends,w.actor,w.department,w.manager
 from shift s join staff w ON w.id=s.staff where s.id=$1 for update of s`,
        [id],
      )
    )[0]
  }
  private async audit(
    m: EntityManager,
    actor: string,
    action: string,
    id: string,
    before: unknown,
    after: unknown,
    reason: string | null,
    correlation: string,
  ) {
    await m.query(
      `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,reason,correlation,occurred)
 values($1,$2,$3,'shift',$4,$5,$6,$7,$8,now())`,
      [
        randomUUID(),
        actor,
        action,
        id,
        JSON.stringify(before),
        JSON.stringify(after),
        reason,
        correlation,
      ],
    )
  }
  create(i: Parameters<Shifts['create']>[0]) {
    return stopping<ShiftOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, 'post_shifts', i.key, i.requestHash, i.receipt)
      const v = i.value
      // The person must be active and inside the scheduler's reach. All other cases look the same.
      const w = (
        await m.query(`select w.id from staff w where w.id=$6 AND w.active AND ${REACH}`, [
          ...args({ ...i.reach, own: false }, i.actor),
          v.staff,
        ])
      )[0]
      if (!w) throw stop('unknown_staff')
      await m.query(`select pg_advisory_xact_lock(hashtext($1))`, ['shift:' + v.staff])
      if (
        (
          await m.query(
            `select 1 from shift where staff=$1 AND state IN ('planned','active') AND starts<$3 AND ends>$2 limit 1`,
            [v.staff, v.starts, v.ends],
          )
        )[0]
      )
        throw stop('overlap')
      // Approved absence blocks scheduling.
      if (
        (
          await m.query(
            `select 1 from leave_request where staff=$1 AND state='approved' AND starts<$3 AND ends>$2 limit 1`,
            [v.staff, v.starts, v.ends],
          )
        )[0]
      )
        throw stop('on_leave')
      await m.query(`insert into shift(id,staff,starts,ends,state) values($1,$2,$3,$4,'planned')`, [
        i.id,
        v.staff,
        v.starts,
        v.ends,
      ])
      await this.audit(
        m,
        i.actor,
        'shift_create',
        i.id,
        {},
        { staff: v.staff, starts: v.starts, ends: v.ends },
        null,
        i.correlation,
      )
      return { outcome: 'done', receipt: i.receipt }
    })
  }
  cancel(i: Parameters<Shifts['cancel']>[0]) {
    return stopping<ShiftOutcome>(this.db, async (m) => {
      const s = await this.lock(m, i.id)
      if (!s) throw stop('not_found')
      // Only someone who may schedule this person may cancel. Anyone else sees nothing.
      const inReach = (
        await m.query(`select 1 from staff w where w.id=$6 AND ${REACH}`, [
          ...args({ ...i.reach, own: false }, i.actor),
          s.staff,
        ])
      )[0]
      if (!inReach) throw stop('not_found')
      await claimKey<Receipt>(m, 'post_shifts_id_cancel', i.key, i.requestHash, null)
      if (s.version !== i.version) throw stop('stale')
      if (s.state !== 'planned') throw stop('invalid_state')
      const [upd] = (await m.query(
        `update shift set state='cancelled',updated_at=now(),version=version+1 where id=$1 returning version,state`,
        [i.id],
      )) as [{ version: number; state: string }[], number]
      // Work the person claimed that falls due inside the shift goes back to its queue for reassignment.
      const [tasks] = (await m.query(
        `update task set state='queued',owner=NULL,claimed=NULL,updated_at=now(),version=version+1
 where state='claimed' AND owner=$1 AND due>=$2 AND due<$3 returning id`,
        [s.staff, s.starts, s.ends],
      )) as [{ id: string }[], number]
      await this.audit(
        m,
        i.actor,
        'shift_cancel',
        i.id,
        { state: 'planned' },
        { state: 'cancelled', tasks_requeued: tasks.length },
        i.reason,
        i.correlation,
      )
      const receipt: Receipt = {
        id: i.id,
        version: upd[0].version,
        state: upd[0].state,
        correlation: i.correlation,
      }
      await saveReceipt(m, 'post_shifts_id_cancel', i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  checkIn(i: Parameters<Shifts['checkIn']>[0]) {
    return stopping<ShiftOutcome>(this.db, async (m) => {
      const s = await this.lock(m, i.id)
      // Only the person on the shift can check in. Anyone else sees nothing.
      if (!s || s.actor !== i.actor) throw stop('not_found')
      await claimKey<Receipt>(m, 'post_shifts_id_check_in', i.key, i.requestHash, null)
      if (s.version !== i.version) throw stop('stale')
      if (s.state !== 'planned') throw stop('invalid_state')
      // The server clock decides. Check-in opens shortly before the start and closes at the end.
      const ok = (
        await m.query(`select (now()>=$1::timestamptz-($3||' minutes')::interval AND now()<$2) ok`, [
          s.starts,
          s.ends,
          String(i.early),
        ])
      )[0].ok
      if (!ok) throw stop('outside_window')
      if (
        (
          await m.query(
            `select 1 from leave_request where staff=$1 AND state='approved' AND starts<=now() AND ends>now() limit 1`,
            [s.staff],
          )
        )[0]
      )
        throw stop('on_leave')
      await m.query(`insert into attendance(id,shift,check_in,state) values($1,$2,now(),'open')`, [
        i.attendance,
        i.id,
      ])
      await m.query(`update shift set state='active',updated_at=now(),version=version+1 where id=$1`, [
        i.id,
      ])
      await this.audit(
        m,
        i.actor,
        'shift_check_in',
        i.id,
        { state: 'planned' },
        { state: 'active', attendance: i.attendance },
        null,
        i.correlation,
      )
      // The receipt names the new attendance, which is what the employee closes later.
      const receipt: Receipt = {
        id: i.attendance,
        version: 1,
        state: 'open',
        correlation: i.correlation,
      }
      await saveReceipt(m, 'post_shifts_id_check_in', i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
