import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  CreateDelayOutcome,
  CreateDelayRefusal,
  DelayPort,
} from '../../application/ports/delay.port'
import type { JobReach } from '../../application/ports/dispatch-create.port'

const stop = (outcome: CreateDelayRefusal) =>
  new Stop<CreateDelayOutcome>({ outcome } as CreateDelayOutcome)
const T = (c: string) => `to_char(d.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `d.id,d.version,d.job,d.dispatch,d.source,d.reason,${T('starts')} starts,${T('ends')} ends,${T('created_at')} created_at,${T('updated_at')} updated_at`
// $1 all, $2 department, $3 assigned, $4 caller's principal. Reach is that of the job, as every job operation.
const JOB_REACH = `($1::boolean OR j.coordinator=(select id from staff where actor=$4) OR exists(select 1 from task t
 left join work_order w on w.id=t.work
 where (t.job=j.id OR w.job=j.id OR t.request=j.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`
const REACH = `exists(select 1 from job j where j.id=d.job AND ${JOB_REACH})`
const args = (r: JobReach, self: string) => [r.all, r.department, r.assigned, self]
const shape = (r: Record<string, unknown>) => {
  for (const k of ['dispatch', 'ends']) if (r[k] === null) delete r[k]
  return r as never
}
/** A little slack for clocks that disagree. */
const SKEW_MS = 60_000

export class DelayRepository implements DelayPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<DelayPort['list']>[0],
    f: Parameters<DelayPort['list']>[1],
    self: string,
    x: JobReach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from delay d where ${REACH}
 AND ($5::uuid IS NULL OR d.job=$5) AND ($6::uuid IS NULL OR d.dispatch=$6)
 AND ($7::timestamptz IS NULL OR d.updated_at>$7)
 AND ($8::timestamptz IS NULL OR (d.updated_at,d.id)>($8,$9::uuid))
 ORDER BY d.updated_at,d.id LIMIT $10`,
      [
        ...args(x, self),
        f.job ?? null,
        f.dispatch ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, x: JobReach) {
    const row = (
      await this.db.query(`select ${COLS} from delay d where d.id=$5 AND ${REACH}`, [
        ...args(x, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  create(i: Parameters<DelayPort['create']>[0]) {
    const scope = 'post_delays',
      v = i.value
    return stopping<CreateDelayOutcome>(this.db, async (m) => {
      const j = (
        await m.query(`select j.id,j.state from job j where j.id=$5 AND ${JOB_REACH}`, [
          i.reach.all,
          i.reach.department,
          i.reach.assigned,
          i.principal,
          v.job,
        ])
      )[0]
      if (!j) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (['closed', 'terminated'].includes(j.state)) throw stop('job_closed')
      if (
        v.dispatch &&
        (await m.query(`select 1 from dispatch where id=$1 AND job=$2`, [v.dispatch, j.id])).length === 0
      )
        throw stop('invalid_dispatch')
      // A delay is a record of something that happened, so it cannot reach into the future.
      const limit = Date.now() + SKEW_MS
      if (Date.parse(v.starts) > limit || (v.ends !== undefined && Date.parse(v.ends) > limit))
        throw stop('invalid_period')
      const id = randomUUID()
      await m.query(
        `insert into delay(id,job,dispatch,source,starts,ends,reason) values($1,$2,$3,$4,$5,$6,$7)`,
        [id, j.id, v.dispatch ?? null, v.source, v.starts, v.ends ?? null, v.reason],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,'delay_create','delay',$3,$4,$5,$6,now())`,
        [
          randomUUID(),
          i.principal,
          id,
          JSON.stringify({ job: j.id, source: v.source, starts: v.starts, ends: v.ends ?? null }),
          v.reason,
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: v.ends ? 'closed' : 'open',
        correlation: i.correlation,
        related: [j.id, ...(v.dispatch ? [v.dispatch] : [])],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
