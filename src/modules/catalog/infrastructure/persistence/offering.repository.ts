import type { DataSource } from 'typeorm'
import type { OfferingPort } from '../../application/ports/offering.port'

const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
// A service is offered only when it is switched on and everything it needs is ready:
// an active category, published forms, and an approved price policy.
const ENABLED = `s.active
 AND EXISTS (select 1 from lookup c where c.id=s.category AND c.active)
 AND EXISTS (select 1 from template w where w.id=s.workflow AND w.state='published')
 AND EXISTS (select 1 from template i where i.id=s.intake AND i.state='published')
 AND EXISTS (select 1 from template x where x.id=s.qc AND x.state='published')
 AND (s.diagnosis IS NULL OR EXISTS (select 1 from template d where d.id=s.diagnosis AND d.state='published'))
 AND EXISTS (select 1 from policy p where p.id=s.pricing AND p.state='approved')`
// $1 make, $2 model, $3 year. With no make given, no vehicle filter applies.
const FITS = `($1::uuid IS NULL OR EXISTS (select 1 from eligibility e where e.service=s.id AND e.make=$1
 AND ($2::uuid IS NULL OR e.model IS NULL OR e.model=$2)
 AND ($3::int IS NULL OR ((e.from_year IS NULL OR e.from_year<=$3) AND (e.to_year IS NULL OR e.to_year>=$3)))))`
const shape = (r: Record<string, unknown>) => {
  for (const k of ['low', 'high', 'minutes', 'options', 'condition']) if (r[k] === null) delete r[k]
  // bigint columns arrive as strings. The contract wants integers.
  for (const k of ['low', 'high']) if (typeof r[k] === 'string') r[k] = Number(r[k])
  return r as never
}

export class OfferingRepository implements OfferingPort {
  constructor(private readonly db: DataSource) {}
  async list(p: Parameters<OfferingPort['list']>[0], v: Parameters<OfferingPort['list']>[1]) {
    const rows = await this.db.query(
      `select s.id,s.code,s.category,s.name_en,s.name_ar,s.description_en,s.description_ar,s.priority,s.methods,
 s.price_mode,s.low,s.high,s.minutes,s.intake,${T('s.updated_at')} mark
 from service s where ${ENABLED} AND ${FITS}
 AND ($4::timestamptz IS NULL OR s.updated_at>$4)
 AND ($5::timestamptz IS NULL OR (s.updated_at,s.id)>($5,$6::uuid))
 ORDER BY s.updated_at,s.id LIMIT $7`,
      [
        v.make ?? null,
        v.model ?? null,
        v.year ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async questions(service: string, p: Parameters<OfferingPort['questions']>[1]) {
    const s = (
      await this.db.query(`select s.intake from service s where s.id=$1 AND ${ENABLED}`, [service])
    )[0]
    if (!s) return null
    const rows = await this.db.query(
      `select q.id,q.code,q.label_en,q.label_ar,q.position,q.kind,q.required,q.options,q.condition,${T('q.updated_at')} mark
 from question q where q.template=$1
 AND ($2::timestamptz IS NULL OR q.updated_at>$2)
 AND ($3::timestamptz IS NULL OR (q.updated_at,q.id)>($3,$4::uuid))
 ORDER BY q.updated_at,q.id LIMIT $5`,
      [s.intake, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
    return rows.map(shape)
  }
}
