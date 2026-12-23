import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { CashBatchDone, CashBatchPort } from '../../application/ports/cash-batch.port'
import type { CashBatch, CashBatchSummary } from '../../domain/rules/cash-batch.rules'
import { reachArgs } from './adjustment-reach.repository'

const stop = (outcome: string) => new Stop<CashBatchDone>({ outcome })
const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `b.id,b.version,b.agent,to_char(b.day,'YYYY-MM-DD') as day,b.expected::float8 expected,b.actual::float8 actual,
 b.variance::float8 variance,b.reviewer,b.reason,b.state,${T('b.created_at')} created_at,${T('b.updated_at')} updated_at`
/** $1 all, $2 department, $3 assigned, $4 caller. A batch is reached by its agent, its reviewer or the agent's department. */
const REACH = `($3::boolean IS NOT NULL AND ($1::boolean OR b.agent=(select id from staff where actor=$4) OR b.reviewer=(select id from staff where actor=$4)
 OR ($2::boolean AND exists(select 1 from staff s where s.id=b.agent AND s.department=(select department from staff where actor=$4)))))`
const shape = (x: Record<string, unknown>) => {
  for (const k of Object.keys(x)) if (x[k] === null) delete x[k]
  return x as unknown as CashBatch
}

export class CashBatchRepository implements CashBatchPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<CashBatchPort['list']>[0],
    f: Parameters<CashBatchPort['list']>[1],
    self: string,
    r: Parameters<CashBatchPort['list']>[3],
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('b.updated_at')} mark from cash_batch b where ${REACH}
 AND ($5::uuid IS NULL OR b.agent=$5) AND ($6::uuid IS NULL OR b.reviewer=$6) AND ($7::text IS NULL OR b.state=$7)
 AND ($8::timestamptz IS NULL OR b.updated_at>$8)
 AND ($9::timestamptz IS NULL OR (b.updated_at,b.id)>($9,$10::uuid))
 ORDER BY b.updated_at,b.id LIMIT $11`,
      [
        ...reachArgs(r, self),
        f.agent ?? null,
        f.reviewer ?? null,
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map((x: Record<string, unknown>) => ({ ...shape(x), mark: x.mark as string }))
  }
  async find(id: string, self: string, r: Parameters<CashBatchPort['find']>[2]) {
    const row = (
      await this.db.query(`select ${COLS} from cash_batch b where b.id=$5 AND ${REACH}`, [
        ...reachArgs(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  async summary(
    id: string,
    self: string,
    r: Parameters<CashBatchPort['summary']>[2],
  ): Promise<CashBatchSummary | null> {
    const row = (
      await this.db.query(
        `select b.id,to_char(b.day,'YYYY-MM-DD') as day,b.state from cash_batch b where b.id=$5 AND ${REACH}`,
        [...reachArgs(r, self), id],
      )
    )[0]
    return row ?? null
  }
  create(i: Parameters<CashBatchPort['create']>[0]) {
    const scope = 'post_cash_batches',
      v = i.value
    return stopping<CashBatchDone>(this.db, async (m) => {
      const agent = (await m.query('select id from staff where actor=$1', [i.principal]))[0]?.id
      if (!agent) throw stop('not_staff')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (v.day > new Date().toISOString().slice(0, 10)) throw stop('future_day')
      // Only the collector's own cash, received that day and not in another batch.
      const pays = await m.query(
        `select p.id,p.amount::float8 amount from payment p
 where p.id=any($1::uuid[]) AND p.method='cash' AND p.receiver=$2 AND p.state<>'rejected'
 AND (p.received at time zone 'UTC')::date=$3::date
 AND not exists(select 1 from cash_entry e where e.payment=p.id) for update of p`,
        [v.receipts, agent, v.day],
      )
      if (pays.length !== v.receipts.length) throw stop('receipt_unusable')
      const expected = pays.reduce((s: number, x: { amount: number }) => s + x.amount, 0)
      const variance = v.actual - expected
      if (variance !== 0 && !v.reason) throw stop('reason_required')
      const dup = await m.query('select 1 from cash_batch where agent=$1 AND day=$2 for update', [
        agent,
        v.day,
      ])
      if (dup.length) throw stop('already_submitted')
      const id = randomUUID()
      await m.query(
        `insert into cash_batch(id,agent,day,expected,actual,variance,reason,state) values($1,$2,$3,$4,$5,$6,$7,'submitted')`,
        [id, agent, v.day, expected, v.actual, variance, v.reason ?? null],
      )
      for (const p of pays)
        await m.query('insert into cash_entry(id,batch,payment) values($1,$2,$3)', [
          randomUUID(),
          id,
          p.id,
        ])
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,'cash_batch_submit','cash_batch',$3,$4,$5,$6,now())`,
        [
          randomUUID(),
          i.principal,
          id,
          JSON.stringify({ day: v.day, expected, actual: v.actual, variance, receipts: v.receipts }),
          v.reason ?? null,
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'submitted',
        correlation: i.correlation,
        related: v.receipts,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  settle(i: Parameters<CashBatchPort['settle']>[0]) {
    const scope = 'post_cash_batches_id_settle',
      v = i.value
    return stopping<CashBatchDone>(this.db, async (m) => {
      const b = (
        await m.query(
          `select b.id,b.version,b.state,b.agent from cash_batch b where b.id=$5 AND ${REACH} for update of b`,
          [...reachArgs(i.reach, i.principal), i.id],
        )
      )[0]
      if (!b) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      const me = (await m.query('select id from staff where actor=$1', [i.principal]))[0]?.id
      if (!me) throw stop('not_staff')
      if (b.version !== i.version) throw stop('stale')
      if (b.agent === me) throw stop('self_settle')
      if (b.state === 'settled') throw stop('already_settled')
      const state = v.decision === 'settle' ? 'settled' : 'disputed'
      await m.query(
        `update cash_batch set state=$2,reviewer=$3,reason=coalesce($4,reason),version=version+1,updated_at=now() where id=$1`,
        [b.id, state, me, v.reason ?? null],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,reason,correlation,occurred)
 values($1,$2,$3,'cash_batch',$4,$5,$6,$7,$8,now())`,
        [
          randomUUID(),
          i.principal,
          'cash_batch_' + v.decision,
          b.id,
          JSON.stringify({ state: b.state }),
          JSON.stringify({ state }),
          v.reason ?? null,
          i.correlation,
        ],
      )
      const receipt: Receipt = { id: b.id, version: b.version + 1, state, correlation: i.correlation }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
