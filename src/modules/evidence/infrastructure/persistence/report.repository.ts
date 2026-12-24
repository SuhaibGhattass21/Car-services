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

/** An approved expense is reached through its job, or, for an internal purchase, through the department. */
const EXPENSE_REACH = `($1::boolean OR exists(select 1 from job j where j.id=e.job AND ${JOB_RULE})
 OR ($2::boolean AND exists(select 1 from purchase pu where pu.id=e.purchase AND pu.job IS NULL
   AND pu.department=(select department from staff where actor=$4))))`
/** The reports that do not take a department keep the parameter, so every report binds the same ten. */
const ANY_DEPARTMENT = '($7::uuid IS NULL OR true)'
const ALL_BOUND = '($2::boolean IS NOT NULL AND $3::boolean IS NOT NULL AND $4::uuid IS NOT NULL)'
const INCURRED = (a: string) =>
  `${a}.incurred>=$5 AND ${a}.incurred<$6 AND ($8::timestamptz IS NULL OR ${a}.updated_at>$8)`
/** What was settled against an expense: its share of every settlement that has not been reversed. */
const SETTLED = `cross join lateral (select coalesce(sum(i.amount),0) settled from settlement_item i
 join settlement st on st.id=i.settlement where i.expense=e.id AND st.state<>'reversed') s`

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
  payables_outstanding: {
    code: 'payable_outstanding',
    unit: 'EGP_minor',
    money: true,
    sql: `select max(e.payee) grp,count(*)::int n,sum(e.amount-s.settled)::float8 amount from expense e ${SETTLED}
 where e.state='approved' AND e.amount-s.settled>0 AND ${INCURRED('e')} AND ${ANY_DEPARTMENT} AND ${EXPENSE_REACH}
 group by coalesce(e.provider::text,lower(e.payee)) ${TAIL}`,
  },
  job_costs: {
    code: 'job_cost',
    unit: 'EGP_minor',
    money: true,
    sql: `select j.ref grp,count(*)::int n,sum(e.amount)::float8 amount from expense e join job j on j.id=e.job
 where e.state='approved' AND ${INCURRED('e')} AND ${JOB_RULE} AND ${IN_DEPARTMENT} group by j.ref ${TAIL}`,
  },
  advances_unallocated: {
    code: 'advance_unallocated',
    unit: 'EGP_minor',
    money: true,
    // Money already paid out that no expense has claimed. Only organization scope sees it: it belongs to no job.
    sql: `select max(s.payee) grp,count(*)::int n,sum(s.amount-coalesce(m.matched,0))::float8 amount from settlement s
 left join lateral (select sum(i.amount) matched from settlement_item i where i.settlement=s.id) m on true
 where s.state='paid' AND s.amount-coalesce(m.matched,0)>0 AND s.created_at>=$5 AND s.created_at<$6
 AND ($8::timestamptz IS NULL OR s.updated_at>$8) AND $1::boolean AND ${ANY_DEPARTMENT} AND ${ALL_BOUND}
 group by coalesce(s.provider::text,lower(s.payee)) ${TAIL}`,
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
