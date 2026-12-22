import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  ConsumptionPort,
  CreateConsumptionOutcome,
  CreateConsumptionRefusal,
} from '../../application/ports/consumption.port'
import type { Consumption } from '../../domain/rules/consumption.rules'
import { JOB_RULE, reachArgs } from './purchase-reach.repository'

const stop = (outcome: CreateConsumptionRefusal) =>
  new Stop<CreateConsumptionOutcome>({ outcome } as CreateConsumptionOutcome)
const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const dec4 = (n: bigint) => `${n / 10_000n}.${(n % 10_000n).toString().padStart(4, '0')}`
/** A consumption is reached through the job of its work order. */
const REACH = `exists(select 1 from work_order w join job j ON j.id=w.job where w.id=c.work AND ${JOB_RULE})`
const COLS = `c.id,c.version,c.work,c.movement,c.description,c.qty,c.unit,c.technician,
 ${T('c.created_at')} created_at,${T('c.updated_at')} updated_at`
const shape = (r: Record<string, unknown>): Consumption => {
  for (const k of Object.keys(r)) if (r[k] === null) delete r[k]
  return { ...r, qty: Number(r.qty) } as unknown as Consumption
}

export class ConsumptionRepository implements ConsumptionPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<ConsumptionPort['list']>[0],
    f: Parameters<ConsumptionPort['list']>[1],
    self: string,
    r: Parameters<ConsumptionPort['list']>[3],
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('c.updated_at')} mark from consumption c where ${REACH}
 AND ($5::uuid IS NULL OR c.work=$5) AND ($6::uuid IS NULL OR c.movement=$6) AND ($7::uuid IS NULL OR c.technician=$7)
 AND ($8::timestamptz IS NULL OR c.updated_at>$8)
 AND ($9::timestamptz IS NULL OR (c.updated_at,c.id)>($9,$10::uuid))
 ORDER BY c.updated_at,c.id LIMIT $11`,
      [
        ...reachArgs(r, self),
        f.work ?? null,
        f.movement ?? null,
        f.technician ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map((x: Record<string, unknown>) => ({ ...shape(x), mark: x.mark as string }))
  }
  async find(id: string, self: string, r: Parameters<ConsumptionPort['find']>[2]) {
    const row = (
      await this.db.query(`select ${COLS} from consumption c where c.id=$5 AND ${REACH}`, [
        ...reachArgs(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  create(i: Parameters<ConsumptionPort['create']>[0]) {
    const scope = 'post_consumptions',
      v = i.value
    return stopping<CreateConsumptionOutcome>(this.db, async (m) => {
      const tech = (await m.query(`select id from staff where actor=$1`, [i.principal]))[0]?.id as
        string | undefined
      if (!tech) throw stop('not_staff')
      const w = (
        await m.query(
          `select w.id,w.state from work_order w
 where w.id=$5 AND exists(select 1 from job j where j.id=w.job AND ${JOB_RULE}) for update of w`,
          [...reachArgs(i.reach, i.principal), v.work],
        )
      )[0]
      if (!w) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (w.state === 'cancelled') throw stop('work_closed')
      if (v.movement) {
        // Use is checked against the stock that was issued to this work order.
        const mv = (
          await m.query(`select id,qty from movement where id=$1 AND kind='issue' AND work=$2`, [
            v.movement,
            w.id,
          ])
        )[0]
        if (!mv) throw stop('invalid_movement')
        const used = (
          await m.query(`select coalesce(sum(qty),0) used from consumption where movement=$1`, [mv.id])
        )[0].used
        if (Number(used) + Number(dec4(v.qty)) > Number(mv.qty) + 1e-9) throw stop('movement_exceeded')
      }
      const id = randomUUID()
      await m.query(
        `insert into consumption(id,work,movement,description,qty,unit,technician) values($1,$2,$3,$4,$5,$6,$7)`,
        [id, w.id, v.movement ?? null, v.description, dec4(v.qty), v.unit, tech],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'consumption_create','consumption',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.principal,
          id,
          JSON.stringify({ work: w.id, movement: v.movement ?? null, qty: dec4(v.qty) }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'recorded',
        correlation: i.correlation,
        related: [w.id, ...(v.movement ? [v.movement] : [])],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
