import type { DataSource } from 'typeorm'
import type { TransitionReach, TransitionPort } from '../../application/ports/transition.port'

const T = (c: string) => `to_char(t.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `t.id,t.version,t.target_type,t.target,t.previous,t.current,t.reason,t.actor,t.correlation,
 ${T('created_at')} created_at,${T('updated_at')} updated_at,${T('occurred')} occurred,
 (select extract(epoch from t.occurred-max(p.occurred))::bigint from transition p
   where p.target_type=t.target_type AND p.target=t.target AND (p.occurred,p.id)<(t.occurred,t.id)) elapsed_seconds`
const FROM = `transition t left join staff a on a.actor=t.actor`
// $1 all, $2 department, $3 own, $4 related, $5 caller's principal. A change by the system has no staff row.
const REACH = `($1::boolean
 OR ($2::boolean AND a.department=(select department from staff where actor=$5))
 OR ($3::boolean AND t.actor=$5)
 OR ($4::boolean AND a.manager=(select id from staff where actor=$5)))`
const args = (x: TransitionReach, self: string) => [x.all, x.department, x.own, x.related, self]
const shape = (r: Record<string, unknown>) => {
  for (const k of ['previous', 'reason', 'actor']) if (r[k] === null) delete r[k]
  if (r.elapsed_seconds === null) delete r.elapsed_seconds
  else r.elapsed_seconds = Number(r.elapsed_seconds)
  return r as never
}

export class TransitionRepository implements TransitionPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<TransitionPort['list']>[0],
    f: Parameters<TransitionPort['list']>[1],
    self: string,
    x: TransitionReach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from ${FROM} where ${REACH}
 AND ($6::uuid IS NULL OR t.actor=$6)
 AND ($7::timestamptz IS NULL OR t.updated_at>$7)
 AND ($8::timestamptz IS NULL OR (t.updated_at,t.id)>($8,$9::uuid))
 ORDER BY t.updated_at,t.id LIMIT $10`,
      [
        ...args(x, self),
        f.actor ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, x: TransitionReach) {
    const row = (
      await this.db.query(`select ${COLS} from ${FROM} where t.id=$6 AND ${REACH}`, [
        ...args(x, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
}
