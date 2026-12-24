import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { WorkshopReach } from '../../application/ports/diagnosis-read.port'
import type {
  CreateRepairLogOutcome,
  CreateRepairLogRefusal,
  RepairLogPort,
} from '../../application/ports/repair-log.port'
import { COMPLETED_SKEW_MS } from '../../domain/rules/repair-log.rules'
import { JOB_OF_WORK, JOB_RULE, reachArgs, T } from './diagnosis-reach.repository'

const stop = (outcome: CreateRepairLogRefusal) =>
  new Stop<CreateRepairLogOutcome>({ outcome } as CreateRepairLogOutcome)
/** A repair log is reached through the job of its work order, like a diagnosis. */
const REACH = `${JOB_OF_WORK}l.work AND ${JOB_RULE})`
const COLS = `l.id,l.version,l.work,l.technician,l.provider,l.performed,l.tests,l.result,l.rating,l.outcome,
 ${['created_at', 'updated_at', 'completed'].map((c) => `${T('l', c)} ${c}`).join(',')}`
/** Optional fields are left out when empty. */
const shape = (r: Record<string, unknown>) => {
  for (const k of Object.keys(r)) if (r[k] === null) delete r[k]
  return r as never
}

export class RepairLogRepository implements RepairLogPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<RepairLogPort['list']>[0],
    f: Parameters<RepairLogPort['list']>[1],
    self: string,
    r: WorkshopReach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('l', 'updated_at')} mark from repair_log l where ${REACH}
 AND ($5::uuid IS NULL OR l.work=$5) AND ($6::uuid IS NULL OR l.technician=$6)
 AND ($7::uuid IS NULL OR l.provider=$7)
 AND ($8::timestamptz IS NULL OR l.updated_at>$8)
 AND ($9::timestamptz IS NULL OR (l.updated_at,l.id)>($9,$10::uuid))
 ORDER BY l.updated_at,l.id LIMIT $11`,
      [
        ...reachArgs(r, self),
        f.work ?? null,
        f.technician ?? null,
        f.provider ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, r: WorkshopReach) {
    const row = (
      await this.db.query(`select ${COLS} from repair_log l where l.id=$5 AND ${REACH}`, [
        ...reachArgs(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  create(i: Parameters<RepairLogPort['create']>[0]) {
    const scope = 'post_repair_logs',
      v = i.value
    return stopping<CreateRepairLogOutcome>(this.db, async (m) => {
      const tech = (await m.query(`select id from staff where actor=$1`, [i.principal]))[0]?.id as
        string | undefined
      if (!tech) throw stop('not_staff')
      const w = (
        await m.query(
          `select w.id,w.state from work_order w where w.id=$5
 AND exists(select 1 from job j where j.id=w.job AND ${JOB_RULE}) for update of w`,
          [...reachArgs(i.reach, i.principal), v.work],
        )
      )[0]
      if (!w) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (w.state === 'cancelled') throw stop('work_closed')
      // A repair log records work that was done: none before the customer's exact approval (BA-04), none before it starts.
      if (w.state === 'pending') throw stop('not_authorized')
      if (w.state === 'authorized') throw stop('not_started')
      if (
        v.provider &&
        (await m.query(`select 1 from provider where id=$1 AND active`, [v.provider])).length === 0
      )
        throw stop('invalid_provider')
      if (Date.parse(v.completed) > Date.now() + COMPLETED_SKEW_MS) throw stop('invalid_completed')
      const id = randomUUID()
      await m.query(
        `insert into repair_log(id,work,technician,provider,performed,tests,result,completed,rating,outcome)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          id,
          w.id,
          tech,
          v.provider ?? null,
          v.performed,
          v.tests,
          v.result,
          v.completed,
          v.rating ?? null,
          v.outcome ?? null,
        ],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,'repair_log_create','repair_log',$3,$4,null,$5,now())`,
        [randomUUID(), i.principal, id, JSON.stringify({ work: w.id, result: v.result }), i.correlation],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: v.result,
        correlation: i.correlation,
        related: [w.id],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
