/**
 * $1 all, $2 department, $3 assigned, $4 caller's principal. A job `j` is reached as coordinator,
 * through a task on it, or, for assigned scope, as crew of a live dispatch.
 */
export const JOB_RULE = `($1::boolean OR j.coordinator=(select id from staff where actor=$4) OR exists(select 1 from task t
 left join work_order w on w.id=t.work
 where (t.job=j.id OR w.job=j.id OR t.request=j.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4))))
 OR ($3::boolean AND exists(select 1 from dispatch d where d.job=j.id AND d.state in ('assigned','accepted','arrived')
   AND (select id from staff where actor=$4) IN (d.engineer,d.technician,d.driver))))`
/** A purchase `p` (left join job `j`) is reached through its job, or for internal ones through its department. */
export const PURCHASE_RULE = `((p.kind='internal' AND ($1::boolean OR ($2::boolean AND
 p.department=(select department from staff where actor=$4)))) OR (p.kind='job' AND ${JOB_RULE}))`
export const reachArgs = (r: { all: boolean; department: boolean; assigned: boolean }, self: string) => [
  r.all,
  r.department,
  r.assigned,
  self,
]
