import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { AdjustmentDone, AdjustmentPort } from '../../application/ports/adjustment.port'
import { voteActionOf, type Adjustment } from '../../domain/rules/adjustment.rules'
import { ADJUSTMENT_REACH, JOB_RULE, reachArgs } from './adjustment-reach.repository'

const stop = (outcome: string) => new Stop<AdjustmentDone>({ outcome })
const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `a.id,a.version,a.invoice,a.payment,a.kind,a.amount::float8 amount,a.reason,a.destination,a.evidence,a.state,
 ${T('a.created_at')} created_at,${T('a.updated_at')} updated_at`
const shape = (x: Record<string, unknown>) => {
  for (const k of Object.keys(x)) if (x[k] === null) delete x[k]
  return x as unknown as Adjustment
}
const PAYMENT_RULE = `($1::boolean OR r.creator=$4
 OR exists(select 1 from job c where c.request=r.id AND c.coordinator=(select id from staff where actor=$4))
 OR exists(select 1 from task t
 left join job j on j.id=t.job left join work_order w on w.id=t.work left join job jw on jw.id=w.job
 where r.id IN (t.request,j.request,jw.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`
type Pay = {
  id: string
  job: string | null
  method: string
  payer: string
  amount: string
  state: string
}
type Inv = { id: string; job: string; state: string; total: string }

export class AdjustmentRepository implements AdjustmentPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<AdjustmentPort['list']>[0],
    f: Parameters<AdjustmentPort['list']>[1],
    self: string,
    r: Parameters<AdjustmentPort['list']>[3],
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('a.updated_at')} mark from adjustment a where ${ADJUSTMENT_REACH}
 AND ($5::uuid IS NULL OR a.invoice=$5) AND ($6::uuid IS NULL OR a.payment=$6)
 AND ($7::uuid IS NULL OR a.evidence=$7) AND ($8::text IS NULL OR a.state=$8)
 AND ($9::timestamptz IS NULL OR a.updated_at>$9)
 AND ($10::timestamptz IS NULL OR (a.updated_at,a.id)>($10,$11::uuid))
 ORDER BY a.updated_at,a.id LIMIT $12`,
      [
        ...reachArgs(r, self),
        f.invoice ?? null,
        f.payment ?? null,
        f.evidence ?? null,
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map((x: Record<string, unknown>) => ({ ...shape(x), mark: x.mark as string }))
  }
  async find(id: string, self: string, r: Parameters<AdjustmentPort['find']>[2]) {
    const row = (
      await this.db.query(`select ${COLS} from adjustment a where a.id=$5 AND ${ADJUSTMENT_REACH}`, [
        ...reachArgs(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  private payment(m: EntityManager, id: string, args: unknown[]) {
    return m
      .query(
        `select p.id,p.job,p.method,p.payer,p.amount::text amount,p.state from payment p join request r on r.id=p.request
 where p.id=$5 AND ${PAYMENT_RULE} for update of p`,
        [...args, id],
      )
      .then((x) => x[0] as Pay | undefined)
  }
  private invoice(m: EntityManager, id: string, args: unknown[]) {
    return m
      .query(
        `select i.id,i.job,i.state,i.total::text total from invoice i join job j on j.id=i.job
 where i.id=$5 AND ${JOB_RULE} for update of i`,
        [...args, id],
      )
      .then((x) => x[0] as Inv | undefined)
  }
  /** What other adjustments of the kind already hold against the same payment or invoice. */
  private async held(
    m: EntityManager,
    column: 'payment' | 'invoice',
    id: string,
    kind: string,
    states: string[],
    except: string | null,
  ) {
    const n = (
      await m.query(
        `select coalesce(sum(amount),0)::text n from adjustment where "${column}"=$1 AND kind=$2 AND state=any($3)
 AND ($4::uuid IS NULL OR id<>$4)`,
        [id, kind, states, except],
      )
    )[0].n
    return Number(n)
  }
  create(i: Parameters<AdjustmentPort['create']>[0]) {
    const scope = 'post_adjustments',
      v = i.value
    return stopping<AdjustmentDone>(this.db, async (m) => {
      const me = (await m.query(`select id from staff where actor=$1 AND active`, [i.principal]))[0]
      if (!me) throw stop('not_staff')
      const args = reachArgs(i.reach, i.principal)
      const pay = v.payment ? await this.payment(m, v.payment, args) : undefined
      if (v.payment && !pay) throw stop('not_found')
      const inv = v.invoice ? await this.invoice(m, v.invoice, args) : undefined
      if (v.invoice && !inv) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (pay && inv && pay.job !== inv.job) throw stop('mismatch')
      if (v.kind === 'refund') {
        if (pay!.state !== 'verified') throw stop('payment_not_verified')
        if (!v.destination) throw stop('destination_required')
        if (pay!.method !== 'cash' && v.destination !== pay!.payer) throw stop('wrong_account')
        const held = await this.held(
          m,
          'payment',
          pay!.id,
          'refund',
          ['requested', 'approved', 'paid', 'applied'],
          null,
        )
        if (held + v.amount > Number(pay!.amount)) throw stop('amount_exceeds')
      } else {
        if (!['issued', 'settled'].includes(inv!.state)) throw stop('invoice_not_adjustable')
        if (v.kind === 'credit') {
          const held = await this.held(
            m,
            'invoice',
            inv!.id,
            'credit',
            ['requested', 'approved', 'paid', 'applied'],
            null,
          )
          if (held + v.amount > Number(inv!.total)) throw stop('amount_exceeds')
        }
      }
      const id = randomUUID()
      await m.query(
        `insert into adjustment(id,invoice,payment,kind,amount,reason,destination,state) values($1,$2,$3,$4,$5,$6,$7,'requested')`,
        [id, v.invoice ?? null, v.payment ?? null, v.kind, v.amount, v.reason, v.destination ?? null],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,'adjustment_create','adjustment',$3,$4,$5,$6,now())`,
        [
          randomUUID(),
          i.principal,
          id,
          JSON.stringify({ kind: v.kind, amount: v.amount, payment: v.payment, invoice: v.invoice }),
          v.reason,
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'requested',
        correlation: i.correlation,
        related: [...(v.payment ? [v.payment] : []), ...(v.invoice ? [v.invoice] : [])],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  apply(i: Parameters<AdjustmentPort['apply']>[0]) {
    const scope = 'post_adjustments_id_apply',
      v = i.value
    return stopping<AdjustmentDone>(this.db, async (m) => {
      const args = reachArgs(i.reach, i.principal)
      const a = (
        await m.query(
          `select a.id,a.version,a.kind,a.state,a.amount::text amount,a.payment,a.invoice from adjustment a
 where a.id=$5 AND ${ADJUSTMENT_REACH} for update of a`,
          [...args, i.id],
        )
      )[0]
      if (!a) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (a.version !== i.version) throw stop('stale')
      if (!['requested', 'approved'].includes(a.state)) throw stop('not_applicable')
      // The person who asked cannot be one of the two approvers, nor apply it.
      const creator = (
        await m.query(
          `select e.actor,s.id staff,s.department from audit_event e left join staff s on s.actor=e.actor
 where e.action='adjustment_create' AND e.target=$1 order by e.occurred limit 1`,
          [a.id],
        )
      )[0]
      if (creator?.actor === i.principal) throw stop('self_apply')
      const votes = (await m.query(
        `select decision,capacity,department,voter from approval
 where target_type='adjustment' AND target=$1 AND revision=$2 AND action=$3 AND ($4::uuid IS NULL OR voter<>$4)`,
        [a.id, a.version, voteActionOf(a.kind), creator?.staff ?? null],
      )) as { decision: string; capacity: string; department: string; voter: string }[]
      const done = async (state: string, evidence: string | null) => {
        await m.query(
          `update adjustment set state=$2,evidence=coalesce($3::uuid,evidence),version=version+1,updated_at=now() where id=$1`,
          [a.id, state, evidence],
        )
        await m.query(
          `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,correlation,occurred)
 values($1,$2,$3,'adjustment',$4,$5,$6,$7,now())`,
          [
            randomUUID(),
            i.principal,
            state === 'applied' ? 'adjustment_apply' : 'adjustment_reject',
            a.id,
            JSON.stringify({ state: a.state }),
            JSON.stringify({ state, votes: votes.length, evidence }),
            i.correlation,
          ],
        )
        const receipt: Receipt = {
          id: a.id,
          version: a.version + 1,
          state,
          correlation: i.correlation,
          related: [...(a.payment ? [a.payment] : []), ...(a.invoice ? [a.invoice] : [])],
        }
        await saveReceipt(m, scope, i.key, receipt)
        return { outcome: 'done', receipt } as AdjustmentDone
      }
      if (votes.some((x) => x.decision === 'reject')) return done('rejected', null)
      const yes = votes.filter((x) => x.decision === 'approve')
      const manager = yes.find(
        (x) => ['manager', 'acting'].includes(x.capacity) && x.department === creator?.department,
      )
      const superAdmin = yes.find((x) => x.capacity === 'super')
      if (!manager || !superAdmin || manager.voter === superAdmin.voter) throw stop('approvals_missing')
      // Proof is a clean file of the caller's that nothing else uses.
      if (a.kind === 'refund' && !v.proof) throw stop('proof_required')
      if (v.proof) {
        const ok = await m.query(
          `select a.id from asset a where a.id=$1 AND a.state='clean' AND a.owner=$2
 AND not exists(select 1 from attachment t where t.asset=a.id)`,
          [v.proof, i.principal],
        )
        if (ok.length === 0) throw stop('invalid_proof')
      }
      // The balance it draws on is locked and counted again.
      const amount = Number(a.amount)
      if (a.kind === 'refund') {
        const pay = await this.payment(m, a.payment, args)
        if (!pay) throw stop('not_found')
        if (pay.state !== 'verified') throw stop('payment_not_verified')
        if (
          (await this.held(m, 'payment', pay.id, 'refund', ['applied'], a.id)) + amount >
          Number(pay.amount)
        )
          throw stop('amount_exceeds')
      } else {
        const inv = await this.invoice(m, a.invoice, args)
        if (!inv) throw stop('not_found')
        if (!['issued', 'settled'].includes(inv.state)) throw stop('invoice_not_adjustable')
        if (
          a.kind === 'credit' &&
          (await this.held(m, 'invoice', inv.id, 'credit', ['applied'], a.id)) + amount >
            Number(inv.total)
        )
          throw stop('amount_exceeds')
      }
      if (v.proof)
        await m.query(
          `insert into attachment(id,asset,target_type,target,purpose,visibility) values($1,$2,'adjustment',$3,'adjustment_proof','operations')`,
          [randomUUID(), v.proof, a.id],
        )
      return done('applied', v.proof ?? null)
    })
  }
}
