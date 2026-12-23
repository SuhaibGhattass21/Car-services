/**
 * $1 all, $2 department, $3 assigned, $4 caller's principal. A payment is reached through its request,
 * an invoice through its job. `a` is the adjustment row.
 */
export const REQUEST_RULE = `($1::boolean OR r.creator=$4
 OR exists(select 1 from job c where c.request=r.id AND c.coordinator=(select id from staff where actor=$4))
 OR exists(select 1 from task t
 left join job j on j.id=t.job left join work_order w on w.id=t.work left join job jw on jw.id=w.job
 where r.id IN (t.request,j.request,jw.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`
export const JOB_RULE = `($1::boolean OR j.coordinator=(select id from staff where actor=$4) OR exists(select 1 from task t
 left join work_order w on w.id=t.work
 where (t.job=j.id OR w.job=j.id OR t.request=j.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`
export const ADJUSTMENT_REACH = `($1::boolean
 OR exists(select 1 from payment p join request r on r.id=p.request where p.id=a.payment AND ${REQUEST_RULE})
 OR exists(select 1 from invoice i join job j on j.id=i.job where i.id=a.invoice AND ${JOB_RULE}))`
export const reachArgs = (r: { all: boolean; department: boolean; assigned: boolean }, self: string) => [
  r.all,
  r.department,
  r.assigned,
  self,
]
