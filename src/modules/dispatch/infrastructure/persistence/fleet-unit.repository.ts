import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  CreateFleetUnitOutcome,
  CreateFleetUnitRefusal,
  FleetUnitPort,
} from '../../application/ports/fleet-unit.port'

const T = (c: string) => `to_char(u.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `u.id,u.version,u.plate,u.kind,u.capacity,u.team,u.driver,u.odometer,u.status,
 ${['created_at', 'updated_at'].map((c) => `${T(c)} ${c}`).join(',')}`
const stop = (outcome: CreateFleetUnitRefusal) =>
  new Stop<CreateFleetUnitOutcome>({ outcome } as CreateFleetUnitOutcome)
const shape = (r: Record<string, unknown>) => {
  for (const k of ['team', 'driver']) if (r[k] === null) delete r[k]
  return r as never
}

export class FleetUnitRepository implements FleetUnitPort {
  constructor(private readonly db: DataSource) {}
  async list(p: Parameters<FleetUnitPort['list']>[0], f: Parameters<FleetUnitPort['list']>[1]) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from fleet_unit u
 WHERE ($1::uuid IS NULL OR u.team=$1) AND ($2::uuid IS NULL OR u.driver=$2)
 AND ($3::timestamptz IS NULL OR u.updated_at>$3)
 AND ($4::timestamptz IS NULL OR (u.updated_at,u.id)>($4,$5::uuid))
 ORDER BY u.updated_at,u.id LIMIT $6`,
      [
        f.team ?? null,
        f.driver ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string) {
    const row = (await this.db.query(`select ${COLS} from fleet_unit u where u.id=$1`, [id]))[0]
    return row ? shape(row) : null
  }
  create(i: Parameters<FleetUnitPort['create']>[0]) {
    const scope = 'post_fleet_units',
      v = i.value
    return stopping<CreateFleetUnitOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      // Plates differing only by case are the same plate.
      if ((await m.query(`select 1 from fleet_unit where lower(plate)=lower($1)`, [v.plate])).length > 0)
        throw stop('duplicate_plate')
      if (v.team && (await m.query(`select 1 from team where id=$1`, [v.team])).length === 0)
        throw stop('invalid_team')
      if (
        v.driver &&
        (await m.query(`select 1 from staff where id=$1 AND active`, [v.driver])).length === 0
      )
        throw stop('invalid_driver')
      const id = randomUUID()
      await m.query(
        `insert into fleet_unit(id,plate,kind,capacity,team,driver,odometer,status) values($1,$2,$3,$4,$5,$6,$7,'available')`,
        [id, v.plate, v.kind, v.capacity, v.team ?? null, v.driver ?? null, v.odometer],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,'fleet_unit_create','fleet_unit',$3,$4,null,$5,now())`,
        [
          randomUUID(),
          i.principal,
          id,
          JSON.stringify({ plate: v.plate, team: v.team ?? null }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'available',
        correlation: i.correlation,
        related: [...(v.team ? [v.team] : []), ...(v.driver ? [v.driver] : [])],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
