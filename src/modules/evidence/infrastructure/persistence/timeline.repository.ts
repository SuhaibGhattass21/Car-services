import type { DataSource } from 'typeorm'
import type { TimelinePort } from '../../application/ports/timeline.port'
import type { TimelineEntry } from '../../domain/rules/timeline.rules'

const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`

export class TimelineRepository implements TimelinePort {
  constructor(private readonly db: DataSource) {}
  async list(job: string, principal: string, p: Parameters<TimelinePort['list']>[2]) {
    // The job's owner, or the delegate of a current authorization on its request.
    const reached = await this.db.query(
      `select 1 from job j where j.id=$1 AND (
 j.owner=(select c.id from customer c join principal x on x.id=c.actor where x.id=$2 AND x.state='active')
 OR exists(select 1 from representative r join principal x on x.id=r.delegate
   where r.request=j.request AND r.delegate=$2 AND r.revoked_at IS NULL AND x.state='active'))`,
      [job, principal],
    )
    if (!reached.length) return null
    const rows = await this.db.query(
      `select m.id,m.code,m.message_ar,m.message_en,${T('m.eta')} eta,${T('m.published')} published,
 ${T('m.updated_at')} mark
 from milestone m where m.job=$1
 AND ($2::timestamptz IS NULL OR m.updated_at>$2)
 AND ($3::timestamptz IS NULL OR (m.updated_at,m.id)>($3,$4::uuid))
 ORDER BY m.updated_at,m.id LIMIT $5`,
      [job, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
    return rows.map((x: Record<string, unknown>) => {
      for (const k of Object.keys(x)) if (x[k] === null) delete x[k]
      return x as unknown as TimelineEntry & { mark: string }
    })
  }
}
