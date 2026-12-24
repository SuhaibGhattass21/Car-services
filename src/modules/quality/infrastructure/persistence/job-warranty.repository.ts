import type { DataSource } from 'typeorm'
import type { JobWarrantyPort } from '../../application/ports/job-warranty.port'
import type { JobWarranty } from '../../domain/rules/job-warranty.rules'

const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`

export class JobWarrantyRepository implements JobWarrantyPort {
  constructor(private readonly db: DataSource) {}
  async list(job: string, principal: string, p: Parameters<JobWarrantyPort['list']>[2]) {
    const own = await this.db.query(
      `select 1 from job j join request r on r.id=j.request where j.id=$1 AND j.owner=(select c.id from customer c join principal x on x.id=c.actor where x.id=$2 AND x.state='active')`,
      [job, principal],
    )
    if (!own.length) return null
    // Coverage on the lines of the quotation the owner accepted; no provider or proof is returned.
    const rows = await this.db.query(
      `select w.id,w.line,w.terms,${T('w.starts')} starts,${T('w.ends')} ends,w.start_event,w.exclusions,
 ${T('w.updated_at')} mark
 from warranty w join quote_line l on l.id=w.line join quotation q on q.id=l.quote
 where q.job=$1 AND q.state='accepted'
 AND ($2::timestamptz IS NULL OR w.updated_at>$2)
 AND ($3::timestamptz IS NULL OR (w.updated_at,w.id)>($3,$4::uuid))
 ORDER BY w.updated_at,w.id LIMIT $5`,
      [job, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
    return rows.map((x: Record<string, unknown>) => {
      for (const k of Object.keys(x)) if (x[k] === null) delete x[k]
      return x as unknown as JobWarranty & { mark: string }
    })
  }
}
