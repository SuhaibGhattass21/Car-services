import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  JobHoldOutcome,
  JobHoldReach,
  JobHoldRefusal,
  JobHoldPort,
} from '../../application/ports/job-hold.port'

const stop = (outcome: JobHoldRefusal) => new Stop<JobHoldOutcome>({ outcome } as JobHoldOutcome)
const T = (c: string) => `to_char(h.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `h.id,h.version,h.request,h.job,h.work,h.department,h.reason,h.next_action,h.cleared_by,${T('opened')} opened,${T('cleared')} cleared,${T('created_at')} created_at,${T('updated_at')} updated_at`
// $1 all, $2 department, $3 assigned, $4 caller's principal. A department reaches the holds it owns, and holds on work its tasks cover.
const REACH = `($1::boolean OR ($2::boolean AND h.department=(select department from staff where actor=$4)) OR exists(select 1 from task t
 left join job j on j.id=t.job left join work_order w on w.id=t.work left join job jw on jw.id=w.job
 where (h.request IN (t.request,j.request,jw.request) OR h.job=t.job OR h.work=t.work)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`
const args = (r: JobHoldReach, self: string) => [r.all, r.department, r.assigned, self]
const shape = (r: Record<string, unknown>) => {
  for (const k of ['job', 'work', 'cleared', 'cleared_by']) if (r[k] === null) delete r[k]
  return r as never
}

export class JobHoldRepository implements JobHoldPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<JobHoldPort['list']>[0],
    f: Parameters<JobHoldPort['list']>[1],
    self: string,
    x: JobHoldReach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from job_hold h where ${REACH}
 AND ($5::uuid IS NULL OR h.request=$5) AND ($6::uuid IS NULL OR h.job=$6) AND ($7::uuid IS NULL OR h.work=$7)
 AND ($8::uuid IS NULL OR h.department=$8) AND ($9::uuid IS NULL OR h.cleared_by=$9)
 AND ($10::timestamptz IS NULL OR h.updated_at>$10)
 AND ($11::timestamptz IS NULL OR (h.updated_at,h.id)>($11,$12::uuid))
 ORDER BY h.updated_at,h.id LIMIT $13`,
      [
        ...args(x, self),
        f.request ?? null,
        f.job ?? null,
        f.work ?? null,
        f.department ?? null,
        f.cleared_by ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, x: JobHoldReach) {
    const row = (
      await this.db.query(`select ${COLS} from job_hold h where h.id=$5 AND ${REACH}`, [
        ...args(x, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  clear(i: Parameters<JobHoldPort['clear']>[0]) {
    const scope = 'post_job_holds_id_clear'
    return stopping<JobHoldOutcome>(this.db, async (m) => {
      const h = (
        await m.query(
          `select h.id,h.version,h.department,h.cleared,h.request,h.job,h.work,
 (select department from staff where actor=$4) mine,(select id from staff where actor=$4) me,
 r.state req_state,j.state job_state,w.state work_state
 from job_hold h join request r on r.id=h.request left join job j on j.id=h.job left join work_order w on w.id=h.work
 where h.id=$5 AND ${REACH} for update of h`,
          [...args(i.reach, i.principal), i.id],
        )
      )[0]
      if (!h) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (h.version !== i.version) throw stop('stale')
      // Only the owning department clears a hold, whatever else the caller can read.
      if (!h.mine || h.mine !== h.department) throw stop('not_owner')
      if (h.cleared) throw stop('cleared')
      // The prerequisites are checked again now: the work the hold sits on must still be open.
      if (
        ['declined', 'cancelled'].includes(h.req_state) ||
        ['closed', 'terminated'].includes(h.job_state) ||
        ['cancelled', 'completed'].includes(h.work_state)
      )
        throw stop('work_closed')
      const [rows] = (await m.query(
        `update job_hold set cleared=now(),cleared_by=$2,updated_at=now(),version=version+1 where id=$1 returning version`,
        [h.id, h.me],
      )) as [{ version: number }[], number]
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'job_hold_clear','job_hold',$3,$4,$5,now())`,
        [randomUUID(), i.principal, h.id, JSON.stringify({ evidence: i.evidence }), i.correlation],
      )
      const receipt: Receipt = {
        id: h.id,
        version: rows[0].version,
        state: 'cleared',
        correlation: i.correlation,
        related: [h.request],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
