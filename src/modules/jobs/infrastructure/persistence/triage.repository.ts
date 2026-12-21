import type { DataSource } from 'typeorm'
import type { TriagePort } from '../../application/ports/triage.port'
import type { RequestReach } from '../../application/ports/request.port'

const T = (c: string) => `to_char(t.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `t.id,t.version,t.request,t.starts,t.smoke,t.leak,t.hot,t.fuel_smell,t.road_hazard,t.preference,t.notes,t.verification,t.verifier,${T('verified_at')} verified_at,${T('created_at')} created_at,${T('updated_at')} updated_at`
// $1 all, $2 department, $3 assigned, $4 caller's principal. Reach is that of the triage's request.
const REACH = `($1::boolean OR exists(select 1 from request r where r.id=t.request AND (r.creator=$4
 OR exists(select 1 from job c where c.request=r.id AND c.coordinator=(select id from staff where actor=$4))
 OR exists(select 1 from task k
 left join job j on j.id=k.job left join work_order w on w.id=k.work left join job jw on jw.id=w.job
 where r.id IN (k.request,j.request,jw.request)
 AND (($2::boolean AND k.department=(select department from staff where actor=$4))
  OR ($3::boolean AND k.owner=(select id from staff where actor=$4)))))))`
const args = (r: RequestReach, self: string) => [r.all, r.department, r.assigned, self]
const shape = (r: Record<string, unknown>) => {
  for (const k of ['notes', 'verifier', 'verified_at']) if (r[k] === null) delete r[k]
  return r as never
}

export class TriageRepository implements TriagePort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<TriagePort['list']>[0],
    f: Parameters<TriagePort['list']>[1],
    self: string,
    x: RequestReach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from triage t where ${REACH}
 AND ($5::uuid IS NULL OR t.request=$5) AND ($6::uuid IS NULL OR t.verifier=$6)
 AND ($7::timestamptz IS NULL OR t.updated_at>$7)
 AND ($8::timestamptz IS NULL OR (t.updated_at,t.id)>($8,$9::uuid))
 ORDER BY t.updated_at,t.id LIMIT $10`,
      [
        ...args(x, self),
        f.request ?? null,
        f.verifier ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, x: RequestReach) {
    const row = (
      await this.db.query(`select ${COLS} from triage t where t.id=$5 AND ${REACH}`, [
        ...args(x, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
}
