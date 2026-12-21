import { randomUUID } from 'node:crypto'
import type { EntityManager } from 'typeorm'
import type { DataSource } from 'typeorm'
import type { AttendanceBook, AttendanceOutcome } from '../../application/ports/attendance.port'
import type { Receipt } from '../../../../shared/receipt'
import type { Attendance } from '../../domain/rules/attendance.rules'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'

const stop = (outcome: Exclude<AttendanceOutcome['outcome'], 'done' | 'replay'>) =>
  new Stop<AttendanceOutcome>({ outcome } as AttendanceOutcome)
const ts = (c: string) => `to_char(a.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `a.id,a.version,a.shift,${ts('check_in')} check_in,${ts('check_out')} check_out,a.reviewer,a.state,
 ${ts('created_at')} created_at,${ts('updated_at')} updated_at`
const shape = (r: Record<string, unknown>) => {
  for (const k of ['check_out', 'reviewer']) if (r[k] === null) delete r[k]
  return r as unknown as Attendance & { mark: string }
}
// $1 all, $2 department, $3 direct reports, $4 own, $5 caller's principal.
const REACH = `($1::boolean
 OR ($2::boolean AND w.department=(select department from staff where actor=$5))
 OR ($3::boolean AND w.manager=(select id from staff where actor=$5))
 OR ($4::boolean AND w.actor=$5))`
const FROM = `attendance a join shift sh ON sh.id=a.shift join staff w ON w.id=sh.staff`

export class PostgresAttendance implements AttendanceBook {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<AttendanceBook['list']>[0],
    f: Parameters<AttendanceBook['list']>[1],
    self: string,
    r: Parameters<AttendanceBook['list']>[3],
  ) {
    const rows = await this.db.query(
      `select ${COLS},${ts('updated_at')} mark from ${FROM} where ${REACH}
 AND ($6::uuid IS NULL OR a.shift=$6) AND ($7::uuid IS NULL OR a.reviewer=$7) AND ($8::text IS NULL OR a.state=$8)
 AND ($9::timestamptz IS NULL OR a.updated_at>$9)
 AND ($10::timestamptz IS NULL OR (a.updated_at,a.id)>($10,$11::uuid))
 ORDER BY a.updated_at,a.id LIMIT $12`,
      [
        r.all,
        r.department,
        r.reports,
        r.own,
        self,
        f.shift ?? null,
        f.reviewer ?? null,
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async own(p: Parameters<AttendanceBook['own']>[0], self: string) {
    const rows = await this.db.query(
      `select a.id,a.shift,${ts('check_in')} check_in,${ts('check_out')} check_out,a.state,${ts('updated_at')} mark
 from ${FROM} where w.actor=$1
 AND ($2::timestamptz IS NULL OR a.updated_at>$2)
 AND ($3::timestamptz IS NULL OR (a.updated_at,a.id)>($3,$4::uuid))
 ORDER BY a.updated_at,a.id LIMIT $5`,
      [self, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, r: Parameters<AttendanceBook['find']>[2]) {
    const row = (
      await this.db.query(`select ${COLS} from ${FROM} where a.id=$6 AND ${REACH}`, [
        r.all,
        r.department,
        r.reports,
        r.own,
        self,
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  /** Locks the interval with its owner. `who` is the person the caller must be, or null for no check. */
  private async lock(m: EntityManager, id: string) {
    return (
      await m.query(
        `select a.id,a.shift,a.version,a.state,a.check_in,a.check_out,a.reviewer,sh.staff,w.actor,w.manager
 from attendance a join shift sh ON sh.id=a.shift join staff w ON w.id=sh.staff where a.id=$1 for update of a`,
        [id],
      )
    )[0]
  }
  private async finish(
    m: EntityManager,
    i: { id: string; key: string; actor: string; correlation: string },
    scope: string,
    action: string,
    before: unknown,
    after: unknown,
    reason: string | null,
    update: { sql: string; args: unknown[] },
  ): Promise<AttendanceOutcome> {
    const [upd] = (await m.query(update.sql, update.args)) as [
      { version: number; state: string }[],
      number,
    ]
    await m.query(
      `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,reason,correlation,occurred)
 values($1,$2,$3,'attendance',$4,$5,$6,$7,$8,now())`,
      [
        randomUUID(),
        i.actor,
        action,
        i.id,
        JSON.stringify(before),
        JSON.stringify(after),
        reason,
        i.correlation,
      ],
    )
    const receipt: Receipt = {
      id: i.id,
      version: upd[0].version,
      state: upd[0].state,
      correlation: i.correlation,
    }
    await saveReceipt(m, scope, i.key, receipt)
    return { outcome: 'done', receipt }
  }
  checkOut(i: Parameters<AttendanceBook['checkOut']>[0]) {
    return stopping<AttendanceOutcome>(this.db, async (m) => {
      const a = await this.lock(m, i.id)
      // Only the person who worked the interval can close it. Anyone else sees nothing.
      if (!a || a.actor !== i.actor) throw stop('not_found')
      await claimKey<Receipt>(m, 'post_attendance_id_check_out', i.key, i.requestHash, null)
      if (a.version !== i.version) throw stop('stale')
      if (a.state !== 'open') throw stop('invalid_state')
      // Closing the interval closes the shift (transition active -> completed).
      await m.query(
        `update shift set state='completed',updated_at=now(),version=version+1 where id=$1 AND state='active'`,
        [a.shift],
      )
      return this.finish(
        m,
        i,
        'post_attendance_id_check_out',
        'attendance_check_out',
        { state: 'open' },
        { state: 'submitted' },
        null,
        {
          sql: `update attendance set check_out=greatest(now(),check_in),state='submitted',reviewer=NULL,updated_at=now(),version=version+1
 where id=$1 returning version,state`,
          args: [i.id],
        },
      )
    })
  }
  correct(i: Parameters<AttendanceBook['correct']>[0]) {
    return stopping<AttendanceOutcome>(this.db, async (m) => {
      const a = await this.lock(m, i.id)
      if (!a || a.actor !== i.actor) throw stop('not_found')
      await claimKey<Receipt>(m, 'post_attendance_id_correct', i.key, i.requestHash, null)
      if (a.version !== i.version) throw stop('stale')
      if (a.state !== 'returned') throw stop('invalid_state')
      const iso = (d: Date | null) => (d ? d.toISOString() : null)
      return this.finish(
        m,
        i,
        'post_attendance_id_correct',
        'attendance_correct',
        { state: 'returned', check_in: iso(a.check_in), check_out: iso(a.check_out) },
        { state: 'submitted', check_in: i.check_in, check_out: i.check_out },
        i.reason,
        {
          sql: `update attendance set check_in=$2,check_out=$3,state='submitted',reviewer=NULL,updated_at=now(),version=version+1
 where id=$1 returning version,state`,
          args: [i.id, i.check_in, i.check_out],
        },
      )
    })
  }
  review(i: Parameters<AttendanceBook['review']>[0]) {
    return stopping<AttendanceOutcome>(this.db, async (m) => {
      const me = (await m.query(`select id from staff where actor=$1 AND active`, [i.actor]))[0]
      const a = await this.lock(m, i.id)
      // Only the worker's direct manager may review. Anyone else sees nothing.
      if (!a || !me || a.manager !== me.id) {
        if (a && me && a.staff === me.id) throw stop('self_review')
        throw stop('not_found')
      }
      if (a.staff === me.id) throw stop('self_review')
      await claimKey<Receipt>(m, 'post_attendance_id_review', i.key, i.requestHash, null)
      if (a.version !== i.version) throw stop('stale')
      if (a.state !== 'submitted') throw stop('invalid_state')
      const next = i.decision === 'approve' ? 'approved' : 'returned'
      return this.finish(
        m,
        i,
        'post_attendance_id_review',
        'attendance_review',
        { state: 'submitted' },
        { state: next, decision: i.decision },
        i.reason ?? null,
        {
          sql: `update attendance set state=$2,reviewer=$3,updated_at=now(),version=version+1 where id=$1 returning version,state`,
          args: [i.id, next, me.id],
        },
      )
    })
  }
}
