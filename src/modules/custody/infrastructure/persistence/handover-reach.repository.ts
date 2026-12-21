import type { HandoverWho } from '../../application/ports/handover-read.port'

/**
 * $1 all, $2 department, $3 assigned, $4 caller's principal, $5 acting as a customer.
 * A customer reaches a handover through the request behind its job: as owner, or as the delegate
 * of a current authorization. Staff reach it through the job, or by being on the crew of a live dispatch.
 */
export const JOB_REACH = `(
 ($5::boolean AND exists(select 1 from request r where r.id=j.request
   AND (r.owner=(select c.id from customer c join principal x on x.id=c.actor where x.id=$4 AND x.state='active')
    OR exists(select 1 from representative p join principal x on x.id=p.delegate
     where p.request=r.id AND p.delegate=$4 AND p.revoked_at IS NULL AND x.state='active'))))
 OR (NOT $5::boolean AND ($1::boolean OR j.coordinator=(select id from staff where actor=$4) OR exists(select 1 from task t
   left join work_order w on w.id=t.work
   where (t.job=j.id OR w.job=j.id OR t.request=j.request)
   AND (($2::boolean AND t.department=(select department from staff where actor=$4))
    OR ($3::boolean AND t.owner=(select id from staff where actor=$4))))
   OR ($3::boolean AND exists(select 1 from dispatch d where d.job=j.id AND d.state in ('assigned','accepted','arrived')
     AND (select id from staff where actor=$4) IN (d.engineer,d.technician,d.driver))))))`
export const HANDOVER_REACH = `exists(select 1 from job j where j.id=h.job AND ${JOB_REACH})`
export const reachArgs = (w: HandoverWho, self: string) => [
  w.all,
  w.department,
  w.assigned,
  self,
  w.customer,
]
export const T = (a: string, c: string) =>
  `to_char(${a}.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
/** The columns a digest covers, in the shapes the digest rule expects. */
export const PACKET_COLS = `h.id,h.version,h.custody,h.job,h.kind,h.from_party,h.to_party,h.location,h.lat::float8 lat,h.lon::float8 lon,
 h.mileage,h.fuel_pct,h.exterior,h.interior,h.damage,h.belongings,h.keys,h.note,h.exception,h.digest,h.state,
 ${T('h', 'captured')} captured,${T('h', 'pin_at')} pin_at`
/** A leg is reached through its job. Same parameters as the job reach. */
export const LEG_REACH = `exists(select 1 from job j where j.id=l.job AND ${JOB_REACH})`
/** A tracking is reached whole by organization scope, otherwise through the job it serves. */
export const TRACKING_REACH = `(t.job IS NOT NULL AND exists(select 1 from job j where j.id=t.job AND ${JOB_REACH}))`
