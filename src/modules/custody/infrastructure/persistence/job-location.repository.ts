import type { DataSource } from 'typeorm'
import type { HandoverWho } from '../../application/ports/handover-read.port'
import type { JobLocationPort } from '../../application/ports/job-location.port'
import { JOB_REACH, reachArgs, T } from './handover-reach.repository'

export class JobLocationRepository implements JobLocationPort {
  constructor(private readonly db: DataSource) {}
  async locate(job: string, self: string, w: HandoverWho, staleAfterSeconds: number) {
    // Only readings of tracking sessions tied to this job and its vehicle: never a field unit's own feed.
    const r = (
      await this.db.query(
        `select j.vehicle subject, x.lat::float8 lat, x.lon::float8 lon, ${T('x', 'captured')} captured,
 CASE WHEN x.captured IS NULL THEN 'unavailable'
  WHEN x.state='active' AND x.captured >= now() - ($7::int * interval '1 second') THEN 'live'
  ELSE 'stale' END status
 from job j
 left join lateral (
  select ps.lat, ps.lon, ps.captured, tr.state from position ps join tracking tr on tr.id=ps.tracking
  where tr.vehicle=j.vehicle AND tr.job=j.id AND tr.unit IS NULL
  order by ps.captured desc, ps.id limit 1) x on true
 where j.id=$6 AND ${JOB_REACH}`,
        [...reachArgs(w, self), job, staleAfterSeconds],
      )
    )[0]
    if (!r) return null
    if (r.captured === null) {
      delete r.lat
      delete r.lon
      delete r.captured
    }
    return r
  }
}
