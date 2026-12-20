import type { DataSource } from 'typeorm'
import type { EmergencyFormPort } from '../../application/ports/emergency-form.port'

const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`

export class EmergencyFormRepository implements EmergencyFormPort {
  constructor(private readonly db: DataSource) {}
  async questions(request: string, p: Parameters<EmergencyFormPort['questions']>[1]) {
    // Only an emergency request that is still open has a form to fill.
    const r = (
      await this.db.query(
        `select 1 from request where id=$1 AND priority='emergency' AND state not in ('declined','cancelled')`,
        [request],
      )
    )[0]
    if (!r) return null
    const rows = await this.db.query(
      `select q.id,q.code,q.label_en,q.label_ar,q.kind,q.required,q.options,q.condition,${T('q.updated_at')} mark
 from question q
 where q.template in (
   select s.intake from request_item ri join service s on s.id=ri.service
   join template t on t.id=s.intake AND t.state='published'
   where ri.request=$1)
 AND ($2::timestamptz IS NULL OR q.updated_at>$2)
 AND ($3::timestamptz IS NULL OR (q.updated_at,q.id)>($3,$4::uuid))
 ORDER BY q.updated_at,q.id LIMIT $5`,
      [request, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
    for (const x of rows) for (const k of ['options', 'condition']) if (x[k] === null) delete x[k]
    return rows
  }
}
