/**
 * $1 all, $2 department, $3 assigned, $4 caller's principal.
 * A diagnosis is reached through the job of its work order: as coordinator, through a task on it,
 * or, for assigned scope, as crew of a live dispatch. `w0` is the work order of the diagnosis.
 */
export const JOB_OF_WORK = `exists(select 1 from work_order w0 join job j on j.id=w0.job where w0.id=`
export const JOB_RULE = `($1::boolean OR j.coordinator=(select id from staff where actor=$4) OR exists(select 1 from task t
 left join work_order w on w.id=t.work
 where (t.job=j.id OR w.job=j.id OR t.request=j.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4))))
 OR ($3::boolean AND exists(select 1 from dispatch d where d.job=j.id AND d.state in ('assigned','accepted','arrived')
   AND (select id from staff where actor=$4) IN (d.engineer,d.technician,d.driver))))`
/** The reach condition for a row `d` of diagnosis. */
export const DIAGNOSIS_REACH = `${JOB_OF_WORK}d.work AND ${JOB_RULE})`
/** The reach condition for a work order given by a parameter placeholder such as `$5`. */
export const WORK_REACH = (param: string) => `${JOB_OF_WORK}${param} AND ${JOB_RULE})`
export const T = (a: string, c: string) =>
  `to_char(${a}.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
export const reachArgs = (r: { all: boolean; department: boolean; assigned: boolean }, self: string) => [
  r.all,
  r.department,
  r.assigned,
  self,
]
