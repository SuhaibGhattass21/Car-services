import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { SettlementDone, SettlementPort } from '../../application/ports/settlement.port'
import { REVERSE_SETTLEMENT_ACTION, type Settlement } from '../../domain/rules/settlement.rules'

const stop = (outcome: string) => new Stop<SettlementDone>({ outcome })
const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `s.id,s.version,s.provider,s.payee,s.amount::float8 amount,s.method,s.proof,s.reference,s.state,
 ${T('s.paid_at')} paid_at,${T('s.created_at')} created_at,${T('s.updated_at')} updated_at`
/** $1 all, $2 department, $3 assigned, $4 caller. Outside organization scope, only settlements of reachable job costs. */
const JOB = `(j.coordinator=(select id from staff where actor=$4) OR exists(select 1 from task t
 left join work_order w on w.id=t.work
 where (t.job=j.id OR w.job=j.id OR t.request=j.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`
const REACH = `($1::boolean OR exists(select 1 from settlement_item i join expense e on e.id=i.expense
 join job j on j.id=e.job where i.settlement=s.id AND ${JOB}))`
const args = (r: { all: boolean; department: boolean; assigned: boolean }, self: string) => [
  r.all,
  r.department,
  r.assigned,
  self,
]
const shape = (x: Record<string, unknown>) => {
  for (const k of Object.keys(x)) if (x[k] === null) delete x[k]
  return x as unknown as Settlement
}
/** What is already committed against an expense ($1) by settlements other than $2 that are not reversed. */
const SETTLED = `select coalesce(sum(i.amount),0)::bigint n from settlement_item i join settlement s on s.id=i.settlement
 where i.expense=$1 AND s.state<>'reversed' AND s.id<>$2`
type Locked = {
  id: string
  version: number
  state: string
  provider: string | null
  amount: string
  has_items: boolean
}

export class SettlementRepository implements SettlementPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<SettlementPort['list']>[0],
    f: Parameters<SettlementPort['list']>[1],
    self: string,
    r: Parameters<SettlementPort['list']>[3],
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('s.updated_at')} mark from settlement s where ${REACH}
 AND ($5::uuid IS NULL OR s.provider=$5) AND ($6::uuid IS NULL OR s.proof=$6) AND ($7::text IS NULL OR s.state=$7)
 AND ($8::timestamptz IS NULL OR s.updated_at>$8)
 AND ($9::timestamptz IS NULL OR (s.updated_at,s.id)>($9,$10::uuid))
 ORDER BY s.updated_at,s.id LIMIT $11`,
      [
        ...args(r, self),
        f.provider ?? null,
        f.proof ?? null,
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map((x: Record<string, unknown>) => ({ ...shape(x), mark: x.mark as string }))
  }
  async find(id: string, self: string, r: Parameters<SettlementPort['find']>[2]) {
    const row = (
      await this.db.query(`select ${COLS} from settlement s where s.id=$5 AND ${REACH}`, [
        ...args(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  private async audit(
    m: EntityManager,
    i: { principal: string; correlation: string },
    action: string,
    target: string,
    before: unknown,
    after: unknown,
  ) {
    await m.query(
      `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,correlation,occurred)
 values($1,$2,$3,'settlement',$4,$5,$6,$7,now())`,
      [
        randomUUID(),
        i.principal,
        action,
        target,
        JSON.stringify(before),
        JSON.stringify(after),
        i.correlation,
      ],
    )
  }
  /** Every matched expense is still approved and would not be paid beyond its amount. */
  private async matched(m: EntityManager, settlement: string) {
    const items: { expense: string; amount: string; state: string; total: string }[] = await m.query(
      `select i.expense,i.amount::text amount,e.state,e.amount::text total from settlement_item i
 join expense e on e.id=i.expense where i.settlement=$1`,
      [settlement],
    )
    for (const x of items) {
      if (x.state !== 'approved') return false
      const other = Number((await m.query(SETTLED, [x.expense, settlement]))[0].n)
      if (other + Number(x.amount) > Number(x.total)) return false
    }
    return true
  }
  private lock(
    m: EntityManager,
    id: string,
    i: { reach: Parameters<SettlementPort['find']>[2]; principal: string },
  ) {
    return m
      .query(
        `select s.id,s.version,s.state,s.provider,s.amount::text amount,
 exists(select 1 from settlement_item x where x.settlement=s.id) has_items
 from settlement s where s.id=$5 AND ${REACH} for update of s`,
        [...args(i.reach, i.principal), id],
      )
      .then((r: Locked[]) => r[0])
  }
  create(i: Parameters<SettlementPort['create']>[0]) {
    const scope = 'post_settlements',
      v = i.value
    return stopping<SettlementDone>(this.db, async (m) => {
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (
        v.provider &&
        !(await m.query('select 1 from provider where id=$1 AND active', [v.provider])).length
      )
        throw stop('bad_provider')
      if (
        (
          await m.query(
            `select 1 from settlement where lower(payee)=lower($1) AND reference=$2 AND amount=$3 AND state<>'reversed'`,
            [v.payee, v.reference, v.amount],
          )
        ).length
      )
        throw stop('duplicate')
      for (const it of v.items) {
        // Only recognised cost of this payee is settled, and never beyond what it is worth.
        const e = (
          await m.query(
            `select e.id,e.state,e.amount::text amount,e.provider,e.payee from expense e where e.id=$1 for update`,
            [it.expense],
          )
        )[0]
        if (!e || e.state !== 'approved') throw stop('bad_expense')
        if (v.provider ? e.provider !== v.provider : e.payee.toLowerCase() !== v.payee.toLowerCase())
          throw stop('bad_expense')
        const other = Number((await m.query(SETTLED, [e.id, i.id]))[0].n)
        if (other + it.amount > Number(e.amount)) throw stop('over_settled')
      }
      await m.query(
        `insert into settlement(id,provider,payee,amount,method,reference,state) values($1,$2,$3,$4,$5,$6,'pending')`,
        [i.id, v.provider ?? null, v.payee, v.amount, v.method, v.reference],
      )
      for (const it of v.items)
        await m.query(`insert into settlement_item(id,settlement,expense,amount) values($1,$2,$3,$4)`, [
          randomUUID(),
          i.id,
          it.expense,
          it.amount,
        ])
      await this.audit(m, i, 'settlement_create', i.id, null, {
        amount: v.amount,
        matched: v.items.length,
        advance: v.items.length === 0,
      })
      const receipt: Receipt = { id: i.id, version: 1, state: 'pending', correlation: i.correlation }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  approve(i: Parameters<SettlementPort['approve']>[0]) {
    const scope = 'post_settlements_id_approve'
    return stopping<SettlementDone>(this.db, async (m) => {
      const s = await this.lock(m, i.id, i)
      if (!s) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (s.version !== i.version) throw stop('stale')
      if (s.state !== 'pending') throw stop('not_pending')
      // Matched obligations, or an advance to a named provider.
      if (s.has_items) {
        if (!(await this.matched(m, s.id))) throw stop('obligation_changed')
      } else if (!s.provider) throw stop('advance_needs_provider')
      await m.query(
        `update settlement set state='approved',version=version+1,updated_at=now() where id=$1`,
        [s.id],
      )
      await this.audit(m, i, 'settlement_approve', s.id, { state: 'pending' }, { state: 'approved' })
      const receipt: Receipt = {
        id: s.id,
        version: s.version + 1,
        state: 'approved',
        correlation: i.correlation,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  pay(i: Parameters<SettlementPort['pay']>[0]) {
    const scope = 'post_settlements_id_pay',
      v = i.value
    return stopping<SettlementDone>(this.db, async (m) => {
      const s = await this.lock(m, i.id, i)
      if (!s) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (s.version !== i.version) throw stop('stale')
      if (s.state !== 'approved') throw stop('not_approved')
      if (Date.parse(v.paid_at) > Date.now() + 60_000) throw stop('future')
      if (
        !(
          await m.query(`select 1 from asset where id=$1 AND owner=$2 AND state='clean'`, [
            v.proof,
            i.principal,
          ])
        ).length
      )
        throw stop('bad_asset')
      // The obligations are rechecked at the moment of payment.
      if (s.has_items && !(await this.matched(m, s.id))) throw stop('obligation_changed')
      await m.query(
        `update settlement set state='paid',paid_at=$2,proof=$3,version=version+1,updated_at=now() where id=$1`,
        [s.id, v.paid_at, v.proof],
      )
      await this.audit(
        m,
        i,
        'settlement_pay',
        s.id,
        { state: 'approved' },
        { state: 'paid', amount: s.amount },
      )
      const receipt: Receipt = {
        id: s.id,
        version: s.version + 1,
        state: 'paid',
        correlation: i.correlation,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  reverse(i: Parameters<SettlementPort['reverse']>[0]) {
    const scope = 'post_settlements_id_reverse',
      v = i.value
    return stopping<SettlementDone>(this.db, async (m) => {
      const s = await this.lock(m, i.id, i)
      if (!s) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (s.version !== i.version) throw stop('stale')
      if (s.state !== 'paid') throw stop('not_paid')
      // A paid reversal needs an applied exception (D04) for this very settlement, asked at its current
      // revision, and good for one reversal; the same rule as reopening a closed job.
      const ex = (
        await m.query(
          `select id,revision from exception_record
 where id=$1 AND target_type='settlement' AND target=$2 AND action=$3 AND state='applied' for update`,
          [v.exception_id, s.id, REVERSE_SETTLEMENT_ACTION],
        )
      )[0]
      if (!ex) throw stop('no_exception')
      if (ex.revision !== s.version) throw stop('stale_exception')
      if (
        !(
          await m.query(`select 1 from asset where id=$1 AND owner=$2 AND state='clean'`, [
            v.proof,
            i.principal,
          ])
        ).length
      )
        throw stop('bad_asset')
      // The original payment date and proof stay on the settlement; the reversal proof is kept beside them.
      await m.query(
        `update settlement set state='reversed',version=version+1,updated_at=now() where id=$1`,
        [s.id],
      )
      await m.query(
        `insert into attachment(id,asset,target_type,target,purpose,visibility) values($1,$2,'settlement',$3,'reversal','related')`,
        [randomUUID(), v.proof, s.id],
      )
      await this.audit(
        m,
        i,
        'settlement_reverse',
        s.id,
        { state: 'paid' },
        { state: 'reversed', exception: ex.id, proof: v.proof, reason: v.reason },
      )
      const receipt: Receipt = {
        id: s.id,
        version: s.version + 1,
        state: 'reversed',
        correlation: i.correlation,
        related: [ex.id],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
