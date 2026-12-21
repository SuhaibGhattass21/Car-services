import type { DataSource } from 'typeorm'
import type { PartnerPort } from '../../application/ports/partner.port'
import { T } from './diagnosis-reach.repository'

export class PartnerRepository implements PartnerPort {
  constructor(private readonly db: DataSource) {}
  async list(p: Parameters<PartnerPort['list']>[0], f: Parameters<PartnerPort['list']>[1]) {
    // Only active partners, and only the columns that say what they can do. Pricing, terms,
    // contract and rating are never selected.
    const rows = await this.db.query(
      `select v.id,v.kind,v.capabilities,v.availability,${T('v', 'updated_at')} mark from provider v
 where v.active
 AND ($1::uuid IS NULL OR exists(select 1 from compatibility c where c.provider=v.id AND c.make=$1))
 AND ($2::timestamptz IS NULL OR v.updated_at>$2)
 AND ($3::timestamptz IS NULL OR (v.updated_at,v.id)>($3,$4::uuid))
 ORDER BY v.updated_at,v.id LIMIT $5`,
      [f.make ?? null, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
    for (const r of rows) if (r.availability === null) delete r.availability
    return rows
  }
}
