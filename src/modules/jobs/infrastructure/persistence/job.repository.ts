import type { DataSource } from 'typeorm'
import type { JobReach, JobPort } from '../../application/ports/job.port'

const T = (c: string) => `to_char(j.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `j.id,j.version,j.ref,j.request,j.vehicle,j.owner,j.coordinator,j.initial_offer,j.custody,j.state,${T('closed_at')} closed_at,${T('created_at')} created_at,${T('updated_at')} updated_at`
// $1 all, $2 department, $3 assigned, $4 caller's principal. A coordinator always reaches their own jobs.
const REACH = `($1::boolean OR j.coordinator=(select id from staff where actor=$4) OR exists(select 1 from task t
 left join work_order w on w.id=t.work
 where (t.job=j.id OR w.job=j.id OR t.request=j.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`
const args = (r: JobReach, self: string) => [r.all, r.department, r.assigned, self]
const shape = (r: Record<string, unknown>) => {
  for (const k of ['owner', 'initial_offer', 'custody', 'closed_at']) if (r[k] === null) delete r[k]
  return r as never
}
export class JobRepository implements JobPort {
  constructor(private readonly db: DataSource) {}
  async find(id: string, self: string, x: JobReach) {
    const row = (
      await this.db.query(`select ${COLS} from job j where j.id=$5 AND ${REACH}`, [...args(x, self), id])
    )[0]
    return row ? shape(row) : null
  }
  async list(
    p: Parameters<JobPort['list']>[0],
    f: Parameters<JobPort['list']>[1],
    self: string,
    x: JobReach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from job j where ${REACH}
 AND ($5::uuid IS NULL OR j.request=$5) AND ($6::uuid IS NULL OR j.vehicle=$6) AND ($7::uuid IS NULL OR j.owner=$7)
 AND ($8::uuid IS NULL OR j.coordinator=$8) AND ($9::uuid IS NULL OR j.initial_offer=$9) AND ($10::uuid IS NULL OR j.custody=$10)
 AND ($11::text IS NULL OR j.state=$11) AND ($12::timestamptz IS NULL OR j.updated_at>$12)
 AND ($13::timestamptz IS NULL OR (j.updated_at,j.id)>($13,$14::uuid))
 ORDER BY j.updated_at,j.id LIMIT $15`,
      [
        ...args(x, self),
        f.request ?? null,
        f.vehicle ?? null,
        f.owner ?? null,
        f.coordinator ?? null,
        f.initial_offer ?? null,
        f.custody ?? null,
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
}
