import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { DeliveryDone, DeliveryPort } from '../../application/ports/delivery.port'
import type { Delivery } from '../../domain/rules/delivery.rules'
import { JOB_RULE, reachArgs } from './qc-reach.repository'

const stop = (outcome: string) => new Stop<DeliveryDone>({ outcome })
const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const REACH = `exists(select 1 from job j where j.id=d.job AND ${JOB_RULE})`
const COLS = `d.id,d.version,d.custody,d.job,d.method,d.location,d.recipient,d.leg,d.return_event,d.reason,d.state,
 ${T('d.created_at')} created_at,${T('d.updated_at')} updated_at,${T('d.planned')} planned`
const shape = (x: Record<string, unknown>) => {
  for (const k of Object.keys(x)) if (x[k] === null) delete x[k]
  return x as unknown as Delivery
}
const AUDIT = `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,reason,correlation,occurred)
 values($1,$2,$3,'delivery',$4,$5,$6,$7,$8,now())`

export class DeliveryRepository implements DeliveryPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<DeliveryPort['list']>[0],
    f: Parameters<DeliveryPort['list']>[1],
    self: string,
    r: Parameters<DeliveryPort['list']>[3],
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('d.updated_at')} mark from delivery d where ${REACH}
 AND ($5::uuid IS NULL OR d.custody=$5) AND ($6::uuid IS NULL OR d.job=$6) AND ($7::uuid IS NULL OR d.leg=$7)
 AND ($8::uuid IS NULL OR d.return_event=$8) AND ($9::text IS NULL OR d.state=$9)
 AND ($10::timestamptz IS NULL OR d.updated_at>$10)
 AND ($11::timestamptz IS NULL OR (d.updated_at,d.id)>($11,$12::uuid))
 ORDER BY d.updated_at,d.id LIMIT $13`,
      [
        ...reachArgs(r, self),
        f.custody ?? null,
        f.job ?? null,
        f.leg ?? null,
        f.return_event ?? null,
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map((x: Record<string, unknown>) => ({ ...shape(x), mark: x.mark as string }))
  }
  async find(id: string, self: string, r: Parameters<DeliveryPort['find']>[2]) {
    const row = (
      await this.db.query(`select ${COLS} from delivery d where d.id=$5 AND ${REACH}`, [
        ...reachArgs(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  create(i: Parameters<DeliveryPort['create']>[0]) {
    const scope = 'post_deliveries',
      v = i.value
    return stopping<DeliveryDone>(this.db, async (m) => {
      // The job row is the lock that keeps two deliveries from being planned at once.
      const j = (
        await m.query(
          `select j.id,j.state,j.custody from job j where j.id=$5 AND ${JOB_RULE} for update of j`,
          [...reachArgs(i.reach, i.principal), v.job],
        )
      )[0]
      if (!j) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (j.custody !== v.custody) throw stop('custody_mismatch')
      if (!['confirmed', 'active', 'ready', 'released'].includes(j.state)) throw stop('job_not_open')
      const c = (await m.query(`select state from custody where id=$1`, [v.custody]))[0]
      if (c.state !== 'held') throw stop('custody_not_held')
      if (Date.parse(v.planned) <= Date.now()) throw stop('invalid_time')
      if (
        (
          await m.query(
            `select 1 from delivery where custody=$1 AND state IN ('planned','rescheduled')`,
            [v.custody],
          )
        ).length > 0
      )
        throw stop('delivery_open')
      if (v.leg) {
        const leg = await m.query(
          `select 1 from leg l where l.id=$1 AND l.job=$2 AND l.custody=$3 AND l.kind='delivery'
 AND l.state NOT IN ('cancelled','completed') AND not exists(select 1 from delivery d where d.leg=l.id)`,
          [v.leg, v.job, v.custody],
        )
        if (leg.length === 0) throw stop('invalid_leg')
      }
      const id = randomUUID()
      await m.query(
        `insert into delivery(id,custody,job,method,location,recipient,planned,leg,state)
 values($1,$2,$3,$4,$5,$6,$7,$8,'planned')`,
        [id, v.custody, v.job, v.method, v.location, v.recipient, v.planned, v.leg ?? null],
      )
      await m.query(AUDIT, [
        randomUUID(),
        i.principal,
        'delivery_create',
        id,
        null,
        JSON.stringify({ custody: v.custody, job: v.job, method: v.method, planned: v.planned }),
        null,
        i.correlation,
      ])
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'planned',
        correlation: i.correlation,
        related: [v.custody, v.job],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  outcome(i: Parameters<DeliveryPort['outcome']>[0]) {
    const scope = 'post_deliveries_id_outcome',
      v = i.value
    return stopping<DeliveryDone>(this.db, async (m) => {
      const d = (
        await m.query(
          `select d.id,d.version,d.state,d.custody,d.job,${T('d.planned')} planned from delivery d
 where d.id=$5 AND ${REACH} for update of d`,
          [...reachArgs(i.reach, i.principal), i.id],
        )
      )[0]
      if (!d) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (d.version !== i.version) throw stop('stale')
      if (!['planned', 'rescheduled'].includes(d.state)) throw stop('delivery_closed')
      let state: string,
        planned: string | null = null,
        reason: string | null = null,
        returnEvent: string | null = null
      if (v.event === 'reschedule') {
        if (Date.parse(v.planned) <= Date.now()) throw stop('invalid_time')
        state = 'rescheduled'
        planned = v.planned
        reason = v.reason ?? null
      } else if (v.event === 'fail') {
        // The vehicle stays in custody; a new delivery can be planned.
        state = 'failed'
        reason = v.reason
      } else {
        const h = await m.query(
          `select h.id from handover h where h.id=$1 AND h.kind='return' AND h.state='verified'
 AND h.custody=$2 AND h.job=$3 AND not exists(select 1 from delivery x where x.return_event=h.id)
 AND exists(select 1 from custody c where c.id=h.custody AND c.state='returned')`,
          [v.handover, d.custody, d.job],
        )
        if (h.length === 0) throw stop('invalid_handover')
        state = 'completed'
        returnEvent = v.handover
      }
      await m.query(
        `update delivery set state=$2,planned=coalesce($3::timestamptz,planned),reason=coalesce($4,reason),
 return_event=coalesce($5::uuid,return_event),version=version+1,updated_at=now() where id=$1`,
        [d.id, state, planned, reason, returnEvent],
      )
      await m.query(AUDIT, [
        randomUUID(),
        i.principal,
        'delivery_' + v.event,
        d.id,
        JSON.stringify({ state: d.state, planned: d.planned }),
        JSON.stringify({ state, planned: planned ?? d.planned, return_event: returnEvent }),
        reason,
        i.correlation,
      ])
      const receipt: Receipt = {
        id: d.id,
        version: d.version + 1,
        state,
        correlation: i.correlation,
        related: [d.custody, d.job],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
