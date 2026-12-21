import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type { LeaveBook, LeaveOutcome } from '../../application/ports/leave-request.port'
import type { Receipt } from '../../../../shared/receipt'
import type { Leave } from '../../domain/rules/leave.rules'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'

const stop = (outcome: Exclude<LeaveOutcome['outcome'], 'done' | 'replay'>) =>
  new Stop<LeaveOutcome>({ outcome } as LeaveOutcome)
const ts = (c: string) => `to_char(l.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `l.id,l.version,l.staff,${ts('starts')} starts,${ts('ends')} ends,l.category,l.reason,l.reviewer,l.state,
 ${ts('created_at')} created_at,${ts('updated_at')} updated_at`
const shape = (r: Record<string, unknown>) => {
  for (const k of ['reason', 'reviewer']) if (r[k] === null) delete r[k]
  return r as unknown as Leave & { mark: string }
}
// $1 all, $2 department, $3 direct reports, $4 own, $5 caller's principal.
const REACH = `($1::boolean
 OR ($2::boolean AND w.department=(select department from staff where actor=$5))
 OR ($3::boolean AND w.manager=(select id from staff where actor=$5))
 OR ($4::boolean AND w.actor=$5))`
const FROM = `leave_request l join staff w ON w.id=l.staff`

export class PostgresLeaveRequests implements LeaveBook {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<LeaveBook['list']>[0],
    f: Parameters<LeaveBook['list']>[1],
    self: string,
    r: Parameters<LeaveBook['list']>[3],
  ) {
    const rows = await this.db.query(
      `select ${COLS},${ts('updated_at')} mark from ${FROM} where ${REACH}
 AND ($6::uuid IS NULL OR l.staff=$6) AND ($7::uuid IS NULL OR l.reviewer=$7) AND ($8::text IS NULL OR l.state=$8)
 AND ($9::timestamptz IS NULL OR l.updated_at>$9)
 AND ($10::timestamptz IS NULL OR (l.updated_at,l.id)>($10,$11::uuid))
 ORDER BY l.updated_at,l.id LIMIT $12`,
      [
        r.all,
        r.department,
        r.reports,
        r.own,
        self,
        f.staff ?? null,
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
  async find(id: string, self: string, r: Parameters<LeaveBook['find']>[2]) {
    const row = (
      await this.db.query(`select ${COLS} from ${FROM} where l.id=$6 AND ${REACH}`, [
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
  private async lock(m: EntityManager, id: string) {
    return (
      await m.query(
        `select l.id,l.version,l.state,l.staff,l.starts,l.ends,w.actor,w.manager
 from leave_request l join staff w ON w.id=l.staff where l.id=$1 for update of l`,
        [id],
      )
    )[0]
  }
  private async change(
    m: EntityManager,
    i: { id: string; key: string; actor: string; correlation: string },
    scope: string,
    action: string,
    reason: string | null,
    after: unknown,
    state: string,
    reviewer: string | null,
  ): Promise<LeaveOutcome> {
    const [upd] = (await m.query(
      `update leave_request set state=$2,reviewer=coalesce($3,reviewer),updated_at=now(),version=version+1
 where id=$1 returning version,state`,
      [i.id, state, reviewer],
    )) as [{ version: number; state: string }[], number]
    await m.query(
      `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,reason,correlation,occurred)
 values($1,$2,$3,'leave_request',$4,$5,$6,$7,$8,now())`,
      [
        randomUUID(),
        i.actor,
        action,
        i.id,
        JSON.stringify({ state: 'pending' }),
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
  create(i: Parameters<LeaveBook['create']>[0]) {
    return stopping<LeaveOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, 'post_leave_requests', i.key, i.requestHash, i.receipt)
      const v = i.value
      const w = (await m.query(`select actor,active from staff where id=$1`, [v.staff]))[0]
      // Without an organization grant a person can only ask for themselves, and learns nothing about others.
      if (!i.onBehalf && (!w || w.actor !== i.actor)) throw stop('not_yours')
      if (!w || !w.active) throw stop('unknown_staff')
      await m.query(`select pg_advisory_xact_lock(hashtext('post_leave_requests'))`)
      if (
        (
          await m.query(
            `select 1 from leave_request where staff=$1 AND state IN ('pending','approved') AND starts<$3 AND ends>$2 limit 1`,
            [v.staff, v.starts, v.ends],
          )
        )[0]
      )
        throw stop('overlap')
      await m.query(
        `insert into leave_request(id,staff,starts,ends,category,reason,state) values($1,$2,$3,$4,$5,$6,'pending')`,
        [i.id, v.staff, v.starts, v.ends, v.category, v.reason ?? null],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'leave_request_create','leave_request',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.actor,
          i.id,
          JSON.stringify({
            staff: v.staff,
            starts: v.starts,
            ends: v.ends,
            category: v.category,
            on_behalf: w.actor !== i.actor,
          }),
          i.correlation,
        ],
      )
      return { outcome: 'done', receipt: i.receipt }
    })
  }
  decide(i: Parameters<LeaveBook['decide']>[0]) {
    return stopping<LeaveOutcome>(this.db, async (m) => {
      const me = (await m.query(`select id from staff where actor=$1 AND active`, [i.actor]))[0]
      const l = await this.lock(m, i.id)
      // Only the direct manager decides. Anyone else sees nothing.
      if (!l || !me || l.manager !== me.id) {
        if (l && me && l.staff === me.id) throw stop('self_review')
        throw stop('not_found')
      }
      await claimKey<Receipt>(m, 'post_leave_requests_id_decide', i.key, i.requestHash, null)
      if (l.version !== i.version) throw stop('stale')
      if (l.state !== 'pending') throw stop('invalid_state')
      // Work already planned inside the period is recorded for the manager, who still decides.
      const clash = (
        await m.query(
          `select (select count(*) from shift where staff=$1 AND state IN ('planned','active') AND starts<$3 AND ends>$2)::int shifts,
 (select count(*) from task where owner=$1 AND state='claimed' AND due>=$2 AND due<$3)::int tasks`,
          [l.staff, l.starts, l.ends],
        )
      )[0]
      const approve = i.decision === 'approve'
      return this.change(
        m,
        i,
        'post_leave_requests_id_decide',
        'leave_request_decide',
        i.reason ?? null,
        {
          state: approve ? 'approved' : 'rejected',
          decision: i.decision,
          planned_shifts: clash.shifts,
          claimed_tasks_due: clash.tasks,
        },
        approve ? 'approved' : 'rejected',
        me.id,
      )
    })
  }
  withdraw(i: Parameters<LeaveBook['withdraw']>[0]) {
    return stopping<LeaveOutcome>(this.db, async (m) => {
      const l = await this.lock(m, i.id)
      // Only the person who asked can withdraw.
      if (!l || l.actor !== i.actor) throw stop('not_found')
      await claimKey<Receipt>(m, 'post_leave_requests_id_withdraw', i.key, i.requestHash, null)
      if (l.version !== i.version) throw stop('stale')
      if (l.state !== 'pending') throw stop('invalid_state')
      return this.change(
        m,
        i,
        'post_leave_requests_id_withdraw',
        'leave_request_withdraw',
        i.reason,
        { state: 'cancelled' },
        'cancelled',
        null,
      )
    })
  }
}
