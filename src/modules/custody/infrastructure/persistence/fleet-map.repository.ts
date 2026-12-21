import type { DataSource } from 'typeorm'
import type { FleetMapPort } from '../../application/ports/fleet-map.port'

const T = (e: string) => `to_char(${e} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`

export class FleetMapRepository implements FleetMapPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<FleetMapPort['list']>[0],
    f: Parameters<FleetMapPort['list']>[1],
    staleAfterSeconds: number,
  ) {
    // The newest reading across every tracking session of the unit; an active session decides "live".
    const rows = await this.db.query(
      `select u.id subject, x.lat::float8 lat, x.lon::float8 lon, ${T('x.captured')} captured, ${T('u.updated_at')} mark,
 CASE WHEN x.captured IS NULL THEN 'unavailable'
  WHEN x.state='active' AND x.captured >= now() - ($1::int * interval '1 second') THEN 'live'
  ELSE 'stale' END status
 from fleet_unit u
 left join team t on t.id=u.team
 left join lateral (
  select ps.lat, ps.lon, ps.captured, tr.state from position ps join tracking tr on tr.id=ps.tracking
  where tr.unit=u.id order by ps.captured desc, ps.id limit 1) x on true
 where ($2::uuid IS NULL OR t.district=$2)
 AND ($3::timestamptz IS NULL OR greatest(u.updated_at, coalesce(x.captured,u.updated_at))>$3)
 AND ($4::timestamptz IS NULL OR (u.updated_at,u.id)>($4,$5::uuid))
 ORDER BY u.updated_at,u.id LIMIT $6`,
      [
        staleAfterSeconds,
        f.district ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    for (const r of rows)
      if (r.captured === null) {
        delete r.lat
        delete r.lon
        delete r.captured
      }
    return rows
  }
}
