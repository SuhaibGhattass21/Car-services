import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  CreateFleetEventOutcome,
  CreateFleetEventRefusal,
  FleetEventPort,
} from '../../application/ports/fleet-event.port'

const T = (c: string) => `to_char(e.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `e.id,e.version,e.unit,e.kind,e.meter,e.liters::float8 liters,e.expense,e.notes,
 ${['occurred', 'next_due', 'created_at', 'updated_at'].map((c) => `${T(c)} ${c}`).join(',')}`
const stop = (outcome: CreateFleetEventRefusal) =>
  new Stop<CreateFleetEventOutcome>({ outcome } as CreateFleetEventOutcome)
/** A little slack for clocks that disagree. */
const SKEW_MS = 60_000
const shape = (r: Record<string, unknown>) => {
  for (const k of ['meter', 'liters', 'next_due', 'expense', 'notes']) if (r[k] === null) delete r[k]
  return r as never
}

export class FleetEventRepository implements FleetEventPort {
  constructor(private readonly db: DataSource) {}
  async list(p: Parameters<FleetEventPort['list']>[0], f: Parameters<FleetEventPort['list']>[1]) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from fleet_event e
 WHERE ($1::uuid IS NULL OR e.unit=$1) AND ($2::uuid IS NULL OR e.expense=$2)
 AND ($3::timestamptz IS NULL OR e.updated_at>$3)
 AND ($4::timestamptz IS NULL OR (e.updated_at,e.id)>($4,$5::uuid))
 ORDER BY e.updated_at,e.id LIMIT $6`,
      [
        f.unit ?? null,
        f.expense ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string) {
    const row = (await this.db.query(`select ${COLS} from fleet_event e where e.id=$1`, [id]))[0]
    return row ? shape(row) : null
  }
  create(i: Parameters<FleetEventPort['create']>[0]) {
    const scope = 'post_fleet_events',
      v = i.value
    return stopping<CreateFleetEventOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      // Lock the unit so two readings for it cannot be checked against each other at once.
      if ((await m.query(`select 1 from fleet_unit where id=$1 for update`, [v.unit])).length === 0)
        throw stop('invalid_unit')
      if (Date.parse(v.occurred) > Date.now() + SKEW_MS) throw stop('invalid_occurred')
      if (
        v.expense &&
        (await m.query(`select 1 from expense where id=$1 AND state<>'void'`, [v.expense])).length === 0
      )
        throw stop('invalid_expense')
      // Readings must rise with time: none earlier is higher, none later is lower.
      if (
        v.meter !== undefined &&
        (
          await m.query(
            `select 1 from fleet_event where unit=$1 AND meter IS NOT NULL
 AND ((occurred<=$2 AND meter>$3) OR (occurred>=$2 AND meter<$3)) limit 1`,
            [v.unit, v.occurred, v.meter],
          )
        ).length > 0
      )
        throw stop('meter_inconsistent')
      const id = randomUUID()
      await m.query(
        `insert into fleet_event(id,unit,kind,occurred,meter,liters,next_due,expense,notes)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          id,
          v.unit,
          v.kind,
          v.occurred,
          v.meter ?? null,
          v.liters ?? null,
          v.next_due ?? null,
          v.expense ?? null,
          v.notes ?? null,
        ],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,'fleet_event_create','fleet_event',$3,$4,null,$5,now())`,
        [randomUUID(), i.principal, id, JSON.stringify({ unit: v.unit, kind: v.kind }), i.correlation],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'recorded',
        correlation: i.correlation,
        related: [v.unit],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
