import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  PaymentSettlePort,
  SettlePaymentOutcome,
  SettlePaymentRefusal,
} from '../../application/ports/payment-settle.port'
import { targetOf, type AllocationInput } from '../../domain/rules/allocation.rules'

const stop = (outcome: SettlePaymentRefusal) =>
  new Stop<SettlePaymentOutcome>({ outcome } as SettlePaymentOutcome)
// $1 all, $2 department, $3 assigned, $4 caller's principal. Reach is that of the payment's request.
const REACH = `($1::boolean OR r.creator=$4
 OR exists(select 1 from job c where c.request=r.id AND c.coordinator=(select id from staff where actor=$4))
 OR exists(select 1 from task t
 left join job j on j.id=t.job left join work_order w on w.id=t.work left join job jw on jw.id=w.job
 where r.id IN (t.request,j.request,jw.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`

type Locked = {
  id: string
  version: number
  request: string
  job: string | null
  method: string
  amount: string
  receiver: string | null
  transaction_ref: string | null
  state: string
}
/** What each kind of target is worth, and whether it belongs to this payment's request (and job). */
const TARGET = {
  component: `select c.amount::text cap from fee_component c join fee_offer f on f.id=c.offer
 where c.id=$1 AND f.request=$2 AND f.state='accepted' for update of c`,
  invoice_line: `select l.total::text cap from invoice_line l join invoice i on i.id=l.invoice join job j on j.id=i.job
 where l.id=$1 AND j.request=$2 AND i.state='issued' AND ($3::uuid IS NULL OR i.job=$3) for update of l`,
  quote: `select q.deposit::text cap from quotation q join job j on j.id=q.job
 where q.id=$1 AND j.request=$2 AND q.state='accepted' AND ($3::uuid IS NULL OR q.job=$3) for update of q`,
} as const

export class PaymentSettleRepository implements PaymentSettlePort {
  constructor(private readonly db: DataSource) {}
  private async lock(
    m: EntityManager,
    i: {
      id: string
      reach: { all: boolean; department: boolean; assigned: boolean }
      principal: string
    },
  ) {
    return (
      await m.query(
        `select p.id,p.version,p.request,p.job,p.method,p.amount::text amount,p.receiver,p.transaction_ref,p.state
 from payment p join request r on r.id=p.request where p.id=$5 AND ${REACH} for update of p`,
        [i.reach.all, i.reach.department, i.reach.assigned, i.principal, i.id],
      )
    )[0] as Locked | undefined
  }
  /** Applies slices of a verified payment. The payment row is already locked, so allocation totals cannot race. */
  private async apply(m: EntityManager, p: Locked, list: AllocationInput[]) {
    let used = Number(
      (
        await m.query(
          `select coalesce(sum(amount),0)::text n from allocation where payment=$1 AND reversed_by IS NULL`,
          [p.id],
        )
      )[0].n,
    )
    const ids: string[] = []
    for (const a of list) {
      const [kind, target] = targetOf(a)
      const t = (
        await m.query(
          TARGET[kind],
          kind === 'component' ? [target, p.request] : [target, p.request, p.job],
        )
      )[0]
      if (!t) throw stop('invalid_target')
      const taken = Number(
        (
          await m.query(
            `select coalesce(sum(amount),0)::text n from allocation where "${kind}"=$1 AND reversed_by IS NULL`,
            [target],
          )
        )[0].n,
      )
      // A charge can be paid once, and a payment can only cover what it holds.
      used += a.amount
      if (used > Number(p.amount) || taken + a.amount > Number(t.cap)) throw stop('over_allocated')
      const id = randomUUID()
      ids.push(id)
      await m.query(`insert into allocation(id,payment,"${kind}",amount) values($1,$2,$3,$4)`, [
        id,
        p.id,
        target,
        a.amount,
      ])
    }
    return ids
  }
  private async audit(
    m: EntityManager,
    actor: string,
    action: string,
    id: string,
    correlation: string,
    data: unknown,
    reason: string | null = null,
  ) {
    await m.query(
      `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,$3,'payment',$4,$5,$6,$7,now())`,
      [randomUUID(), actor, action, id, JSON.stringify(data), reason, correlation],
    )
  }
  allocate(i: Parameters<PaymentSettlePort['allocate']>[0]) {
    const scope = 'post_payments_id_allocate'
    return stopping<SettlePaymentOutcome>(this.db, async (m) => {
      const p = await this.lock(m, i)
      if (!p) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (p.version !== i.version) throw stop('stale')
      if (p.state !== 'verified') throw stop('not_verified')
      const ids = await this.apply(m, p, i.allocations)
      const next = p.version + 1
      await m.query(`update payment set version=$2,updated_at=now() where id=$1`, [p.id, next])
      await this.audit(m, i.principal, 'payment_allocate', p.id, i.correlation, {
        allocations: ids.length,
        amount: i.allocations.reduce((n, a) => n + a.amount, 0),
      })
      const receipt: Receipt = {
        id: p.id,
        version: next,
        state: 'verified',
        correlation: i.correlation,
        related: ids,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  verify(i: Parameters<PaymentSettlePort['verify']>[0]) {
    const scope = 'post_payments_id_verify'
    return stopping<SettlePaymentOutcome>(this.db, async (m) => {
      const p = await this.lock(m, i)
      if (!p) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (p.version !== i.version) throw stop('stale')
      if (p.state !== 'pending') throw stop('wrong_state')
      const me = (await m.query(`select id from staff where actor=$1`, [i.principal]))[0]
      if (!me) throw stop('not_found')
      // Whoever took the money cannot also approve it.
      if (p.receiver === me.id) throw stop('self_verification')
      const v = i.verdict
      let state: string,
        related: string[] = []
      if (v.decision === 'reject') {
        state = 'rejected'
        await m.query(
          `update payment set state='rejected',rejection=$2,verifier=$3,updated_at=now(),version=version+1 where id=$1`,
          [p.id, v.reason, me.id],
        )
      } else {
        state = 'verified'
        // One transfer can be credited once, whatever screenshot came with it.
        if (
          p.transaction_ref !== null &&
          (
            await m.query(
              `select 1 from payment where id<>$1 AND state='verified' AND method=$2 AND transaction_ref=$3 limit 1`,
              [p.id, p.method, p.transaction_ref],
            )
          ).length > 0
        )
          throw stop('duplicate_transaction')
        await m.query(
          `update payment set state='verified',verifier=$2,verified=now(),updated_at=now(),version=version+1 where id=$1`,
          [p.id, me.id],
        )
        if (v.allocations) related = await this.apply(m, p, v.allocations)
      }
      // The review is done either way.
      await m.query(
        `update task set state=$2,finished=now(),updated_at=now(),version=version+1
 where kind='payment_review' AND target_type='payment' AND target=$1 AND state IN ('queued','claimed','submitted')`,
        [p.id, state === 'verified' ? 'approved' : 'returned'],
      )
      await this.audit(
        m,
        i.principal,
        state === 'verified' ? 'payment_verify' : 'payment_reject',
        p.id,
        i.correlation,
        { state, allocations: related.length },
        v.reason ?? null,
      )
      const receipt: Receipt = {
        id: p.id,
        version: p.version + 1,
        state,
        correlation: i.correlation,
        related,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
