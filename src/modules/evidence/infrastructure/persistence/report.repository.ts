import type { DataSource } from 'typeorm'
import type { ReportPort } from '../../application/ports/report.port'
import type { Metric } from '../../domain/rules/report.rules'

/** $1 all, $2 department, $3 assigned, $4 caller, $5 starts, $6 ends, $7 department?, $8 updated_after?, $9 limit, $10 offset. */
const JOB_RULE = `($1::boolean OR j.coordinator=(select id from staff where actor=$4) OR exists(select 1 from task t
 left join work_order w on w.id=t.work
 where (t.job=j.id OR w.job=j.id OR t.request=j.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4))))
 OR ($3::boolean AND exists(select 1 from dispatch d where d.job=j.id AND d.state in ('assigned','accepted','arrived')
   AND (select id from staff where actor=$4) IN (d.engineer,d.technician,d.driver))))`
/** A department filter keeps the jobs that have work of that department. */
const IN_DEPARTMENT = `($7::uuid IS NULL OR exists(select 1 from task t left join work_order w on w.id=t.work
 where (t.job=j.id OR w.job=j.id OR t.request=j.request) AND t.department=$7))`
const PERIOD = (a: string) =>
  `${a}.created_at>=$5 AND ${a}.created_at<$6 AND ($8::timestamptz IS NULL OR ${a}.updated_at>$8)`
const TAIL = `ORDER BY grp LIMIT $9 OFFSET $10`

/** Counts of a job-linked entity by its state. */
const byState = (table: string, a: string) =>
  `select ${a}.state grp,count(*)::int n from ${table} ${a} join job j on j.id=${a}.job
 where ${JOB_RULE} AND ${IN_DEPARTMENT} AND ${PERIOD(a)} group by ${a}.state ${TAIL}`

const SQL: Record<string, { sql: string; code: string; unit: string; money?: boolean }> = {
  jobs_by_state: {
    code: 'jobs',
    unit: 'count',
    sql: `select j.state grp,count(*)::int n from job j
 where ${JOB_RULE} AND ${IN_DEPARTMENT} AND ${PERIOD('j')} group by j.state ${TAIL}`,
  },
  work_orders_by_state: { code: 'work_orders', unit: 'count', sql: byState('work_order', 'w') },
  dispatches_by_state: { code: 'dispatches', unit: 'count', sql: byState('dispatch', 'd') },
  invoices_by_state: {
    code: 'invoices',
    unit: 'EGP_minor',
    money: true,
    sql: `select i.state grp,count(*)::int n,coalesce(sum(i.total),0)::float8 amount from invoice i join job j on j.id=i.job
 where ${JOB_RULE} AND ${IN_DEPARTMENT} AND ${PERIOD('i')} group by i.state ${TAIL}`,
  },
  tasks_overdue: {
    code: 'overdue_tasks',
    unit: 'count',
    // Lateness comes from the recorded due time only; no duration is assumed.
    sql: `select dp.code grp,count(*)::int n from task t join department dp on dp.id=t.department
 where t.state in ('queued','claimed','submitted','returned') AND t.due IS NOT NULL AND t.due<now()
 AND ($1::boolean OR ($2::boolean AND t.department=(select department from staff where actor=$4))
   OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))
 AND ($7::uuid IS NULL OR t.department=$7) AND ${PERIOD('t')} group by dp.code ${TAIL}`,
  },
}

export class ReportRepository implements ReportPort {
  constructor(private readonly db: DataSource) {}
  async run(
    key: string,
    q: Parameters<ReportPort['run']>[1],
    self: string,
    r: Parameters<ReportPort['run']>[3],
    p: Parameters<ReportPort['run']>[4],
    offset: number,
  ) {
    const def = SQL[key]
    const rows: { grp: string; n: number; amount?: number }[] = await this.db.query(def.sql, [
      r.all,
      r.department,
      r.assigned,
      self,
      q.starts,
      q.ends,
      q.department ?? null,
      p.updated_after ?? null,
      p.limit,
      offset,
    ])
    return rows.map((x): Metric => ({
      code: def.code,
      unit: def.unit,
      group: x.grp,
      count: x.n,
      ...(def.money ? { signed_amount: Number(x.amount ?? 0) } : {}),
    }))
  }
}
