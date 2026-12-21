import type { DataSource } from 'typeorm'
import type { WorkOrderReadPort } from '../../application/ports/work-order-read.port'
import type { JobReach } from '../../application/ports/job.port'

const T = (c: string) => `to_char(w.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `w.id,w.version,w.ref,w.job,w.item,w.workshop,w.correction_of,w.failed_qc,w.scope,w.notes,w.state,${T('due')} due,${T('created_at')} created_at,${T('updated_at')} updated_at`
// $1 all, $2 department, $3 assigned, $4 caller's principal. Reach is that of the work order's job.
const REACH = `($1::boolean OR exists(select 1 from job j where j.id=w.job AND (j.coordinator=(select id from staff where actor=$4)
 OR exists(select 1 from task t left join work_order tw on tw.id=t.work
 where (t.job=j.id OR tw.job=j.id OR t.request=j.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))))`
const args = (r: JobReach, self: string) => [r.all, r.department, r.assigned, self]
const shape = (r: Record<string, unknown>) => {
  for (const k of ['workshop', 'correction_of', 'failed_qc', 'due', 'notes'])
    if (r[k] === null) delete r[k]
  return r as never
}

export class WorkOrderReadRepository implements WorkOrderReadPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<WorkOrderReadPort['list']>[0],
    f: Parameters<WorkOrderReadPort['list']>[1],
    self: string,
    x: JobReach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from work_order w where ${REACH}
 AND ($5::uuid IS NULL OR w.job=$5) AND ($6::uuid IS NULL OR w.item=$6) AND ($7::uuid IS NULL OR w.workshop=$7)
 AND ($8::uuid IS NULL OR w.correction_of=$8) AND ($9::uuid IS NULL OR w.failed_qc=$9)
 AND ($10::text IS NULL OR w.state=$10)
 AND ($11::timestamptz IS NULL OR w.updated_at>$11)
 AND ($12::timestamptz IS NULL OR (w.updated_at,w.id)>($12,$13::uuid))
 ORDER BY w.updated_at,w.id LIMIT $14`,
      [
        ...args(x, self),
        f.job ?? null,
        f.item ?? null,
        f.workshop ?? null,
        f.correction_of ?? null,
        f.failed_qc ?? null,
        f.state ?? null,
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
      await this.db.query(`select ${COLS} from work_order w where w.id=$5 AND ${REACH}`, [
        ...args(x, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
}
