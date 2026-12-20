import type { DataSource } from 'typeorm'
import type { AnswerPort, Reach } from '../../application/ports/answer.port'

const T = (c: string) => `to_char(a.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `a.id,a.version,a.submission,a.question,a.status,a.value,a.note,${T('created_at')} created_at,${T('updated_at')} updated_at`
// A task links a person or department to the request or work a submission belongs to.
const LINKED = `(t.request IS NOT NULL AND t.request=s.request) OR (t.work IS NOT NULL AND t.work=s.work)`
// $1 all, $2 department, $3 assigned, $4 own, $5 caller's principal.
const REACH = `($1::boolean
 OR ($4::boolean AND s.author=$5)
 OR ($3::boolean AND EXISTS (select 1 from task t where t.owner=(select id from staff where actor=$5) AND (${LINKED})))
 OR ($2::boolean AND (
   EXISTS (select 1 from task t where t.department=(select department from staff where actor=$5) AND (${LINKED}))
   OR EXISTS (select 1 from staff x where x.actor=s.author AND x.department=(select department from staff where actor=$5)))))`
const FROM = `answer a join submission s ON s.id=a.submission`
const shape = (r: Record<string, unknown>) => {
  for (const k of ['value', 'note']) if (r[k] === null) delete r[k]
  return r as never
}
const args = (r: Reach, self: string) => [r.all, r.department, r.assigned, r.own, self]

export class AnswerRepository implements AnswerPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<AnswerPort['list']>[0],
    f: Parameters<AnswerPort['list']>[1],
    self: string,
    r: Reach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from ${FROM} where ${REACH}
 AND ($6::uuid IS NULL OR a.submission=$6) AND ($7::uuid IS NULL OR a.question=$7)
 AND ($8::timestamptz IS NULL OR a.updated_at>$8)
 AND ($9::timestamptz IS NULL OR (a.updated_at,a.id)>($9,$10::uuid))
 ORDER BY a.updated_at,a.id LIMIT $11`,
      [
        ...args(r, self),
        f.submission ?? null,
        f.question ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, r: Reach) {
    const row = (
      await this.db.query(`select ${COLS} from ${FROM} where a.id=$6 AND ${REACH}`, [
        ...args(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
}
