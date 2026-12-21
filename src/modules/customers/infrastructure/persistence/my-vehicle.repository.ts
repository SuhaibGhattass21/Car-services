import type { DataSource } from 'typeorm'
import type { MyVehiclePort } from '../../application/ports/my-vehicle.port'

export class MyVehicleRepository implements MyVehiclePort {
  constructor(private readonly db: DataSource) {}
  async list(p: Parameters<MyVehiclePort['list']>[0], principal: string) {
    // Active ownership only: a vehicle that was transferred away is gone from this list.
    const rows = await this.db.query(
      `select v.id,v.make,v.model,v.model_year,v.plate,v.color,v.mileage,
 to_char(v.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') mark
 from vehicle v join ownership o on o.vehicle=v.id
 where o.ends IS NULL AND o.customer=(select id from customer where actor=$1)
 AND ($2::timestamptz IS NULL OR v.updated_at>$2)
 AND ($3::timestamptz IS NULL OR (v.updated_at,v.id)>($3,$4::uuid))
 ORDER BY v.updated_at,v.id LIMIT $5`,
      [principal, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
    for (const r of rows) for (const k of ['color', 'mileage']) if (r[k] === null) delete r[k]
    return rows
  }
}
