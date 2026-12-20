import type { DataSource } from 'typeorm'
import type { Reach } from '../../application/ports/answer.port'
import type { SubmissionPort } from '../../application/ports/submission.port'
import { SUBMISSION_FILTERS } from '../../domain/rules/submission.rules'

const T = (c: string) => `to_char(s.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `s.id,s.version,s.template,s.request,s.work,s.handover,s.author,${T('captured')} captured,${T('created_at')} created_at,${T('updated_at')} updated_at`
// A task links a person or department to the request or work a submission belongs to.
const LINKED = `(t.request IS NOT NULL AND t.request=s.request) OR (t.work IS NOT NULL AND t.work=s.work)`
// $1 all, $2 department, $3 assigned, $4 own, $5 caller's principal.
const REACH = `($1::boolean
 OR ($4::boolean AND s.author=$5)
 OR ($3::boolean AND EXISTS (select 1 from task t where t.owner=(select id from staff where actor=$5) AND (${LINKED})))
 OR ($2::boolean AND (
   EXISTS (select 1 from task t where t.department=(select department from staff where actor=$5) AND (${LINKED}))
   OR EXISTS (select 1 from staff x where x.actor=s.author AND x.department=(select department from staff where actor=$5)))))`
const shape = (r: Record<string, unknown>) => {
  for (const k of ['request', 'work', 'handover', 'author']) if (r[k] === null) delete r[k]
  return r as never
}
const args = (r: Reach, self: string) => [r.all, r.department, r.assigned, r.own, self]

export class SubmissionRepository implements SubmissionPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<SubmissionPort['list']>[0],
    f: Parameters<SubmissionPort['list']>[1],
    self: string,
    r: Reach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from submission s where ${REACH}
 AND ($6::uuid IS NULL OR s.template=$6) AND ($7::uuid IS NULL OR s.request=$7) AND ($8::uuid IS NULL OR s.work=$8)
 AND ($9::uuid IS NULL OR s.handover=$9) AND ($10::uuid IS NULL OR s.author=$10)
 AND ($11::timestamptz IS NULL OR s.updated_at>$11)
 AND ($12::timestamptz IS NULL OR (s.updated_at,s.id)>($12,$13::uuid))
 ORDER BY s.updated_at,s.id LIMIT $14`,
      [
        ...args(r, self),
        ...SUBMISSION_FILTERS.map((k) => f[k] ?? null),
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
      await this.db.query(`select ${COLS} from submission s where s.id=$6 AND ${REACH}`, [
        ...args(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
}
