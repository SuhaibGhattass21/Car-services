import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { EvaluationOutcome, Evaluations } from '../../application/ports/evaluation.port'
import type { Receipt } from '../../../../shared/receipt'
import type { Evaluation } from '../../domain/rules/evaluation.rules'
import { claimKey, Stop, stopping } from '../../../../shared/idempotency'

const stop = (outcome: Exclude<EvaluationOutcome['outcome'], 'done' | 'replay'>) =>
  new Stop<EvaluationOutcome>({ outcome } as EvaluationOutcome)
const ts = (c: string) => `to_char(e.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `e.id,e.version,e.staff,e.reviewer,to_char(e.starts,'YYYY-MM-DD') starts,to_char(e.ends,'YYYY-MM-DD') ends,
 e.task_count,e.comments,${ts('created_at')} created_at,${ts('updated_at')} updated_at`
// $1 all, $2 department, $3 direct reports, $4 own, $5 caller's principal.
const REACH = `($1::boolean
 OR ($2::boolean AND w.department=(select department from staff where actor=$5))
 OR ($3::boolean AND w.manager=(select id from staff where actor=$5))
 OR ($4::boolean AND w.actor=$5))`
const FROM = `evaluation e join staff w ON w.id=e.staff`

export class PostgresEvaluations implements Evaluations {
  constructor(private readonly db: DataSource) {}
  list(
    p: Parameters<Evaluations['list']>[0],
    f: Parameters<Evaluations['list']>[1],
    self: string,
    r: Parameters<Evaluations['list']>[3],
  ) {
    return this.db.query(
      `select ${COLS},${ts('updated_at')} mark from ${FROM} where ${REACH}
 AND ($6::uuid IS NULL OR e.staff=$6) AND ($7::uuid IS NULL OR e.reviewer=$7)
 AND ($8::timestamptz IS NULL OR e.updated_at>$8)
 AND ($9::timestamptz IS NULL OR (e.updated_at,e.id)>($9,$10::uuid))
 ORDER BY e.updated_at,e.id LIMIT $11`,
      [
        r.all,
        r.department,
        r.reports,
        r.own,
        self,
        f.staff ?? null,
        f.reviewer ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
  }
  async find(
    id: string,
    self: string,
    r: Parameters<Evaluations['find']>[2],
  ): Promise<Evaluation | null> {
    return (
      (
        await this.db.query(`select ${COLS} from ${FROM} where e.id=$6 AND ${REACH}`, [
          r.all,
          r.department,
          r.reports,
          r.own,
          self,
          id,
        ])
      )[0] ?? null
    )
  }
  create(i: Parameters<Evaluations['create']>[0]) {
    return stopping<EvaluationOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, 'post_evaluations', i.key, i.requestHash, i.receipt)
      const v = i.value
      const me = (await m.query(`select id from staff where actor=$1 AND active`, [i.actor]))[0]
      const sub = (await m.query(`select manager from staff where id=$1`, [v.staff]))[0]
      // Only a direct manager may evaluate. A stranger and a missing person look the same.
      if (!me || !sub || sub.manager !== me.id) throw stop('not_your_report')
      // A period still running cannot be measured. Dates are Cairo calendar days.
      if (
        (
          await m.query(`select ($1::date >= (now() at time zone 'Africa/Cairo')::date) late`, [v.ends])
        )[0].late
      )
        throw stop('period_open')
      await m.query(`select pg_advisory_xact_lock(hashtext('post_evaluations'))`)
      if (
        (
          await m.query(
            `select 1 from evaluation where staff=$1 AND starts<=$3::date AND ends>=$2::date limit 1`,
            [v.staff, v.starts, v.ends],
          )
        )[0]
      )
        throw stop('overlap')
      // Completed work: tasks this person owned that a manager approved, finished inside the period.
      const count = (
        await m.query(
          `select count(*)::int n from task where owner=$1 AND state='approved' AND finished IS NOT NULL
 AND (finished at time zone 'Africa/Cairo')::date BETWEEN $2::date AND $3::date`,
          [v.staff, v.starts, v.ends],
        )
      )[0].n
      await m.query(
        `insert into evaluation(id,staff,reviewer,starts,ends,task_count,comments) values($1,$2,$3,$4,$5,$6,$7)`,
        [i.id, v.staff, me.id, v.starts, v.ends, count, v.comments],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'evaluation_create','evaluation',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.actor,
          i.id,
          JSON.stringify({ staff: v.staff, starts: v.starts, ends: v.ends, task_count: count }),
          i.correlation,
        ],
      )
      return { outcome: 'done', receipt: i.receipt }
    })
  }
}
