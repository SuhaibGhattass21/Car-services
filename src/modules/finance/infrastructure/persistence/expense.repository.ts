import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { ExpenseDone, ExpensePort } from '../../application/ports/expense.port'
import { EXPENSE_CATEGORY_FAMILY, type Expense } from '../../domain/rules/expense.rules'

const stop = (outcome: string) => new Stop<ExpenseDone>({ outcome })
const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `e.id,e.version,e.job,e.purchase,e.provider,e.payee,e.category,e.amount::float8 amount,e.document,e.evidence,e.state,
 ${T('e.incurred')} incurred,${T('e.due')} due,${T('e.created_at')} created_at,${T('e.updated_at')} updated_at`
/** $1 all, $2 department, $3 assigned, $4 caller. Job costs follow the job; internal costs follow the department. */
const JOB = `(j.coordinator=(select id from staff where actor=$4) OR exists(select 1 from task t
 left join work_order w on w.id=t.work
 where (t.job=j.id OR w.job=j.id OR t.request=j.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`
const REACH = `($1::boolean OR exists(select 1 from job j where j.id=e.job AND ${JOB})
 OR ($2::boolean AND exists(select 1 from purchase p where p.id=e.purchase AND p.job IS NULL
   AND p.department=(select department from staff where actor=$4))))`
const args = (r: { all: boolean; department: boolean; assigned: boolean }, self: string) => [
  r.all,
  r.department,
  r.assigned,
  self,
]
const shape = (x: Record<string, unknown>) => {
  for (const k of Object.keys(x)) if (x[k] === null) delete x[k]
  return x as unknown as Expense
}

export class ExpenseRepository implements ExpensePort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<ExpensePort['list']>[0],
    f: Parameters<ExpensePort['list']>[1],
    self: string,
    r: Parameters<ExpensePort['list']>[3],
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('e.updated_at')} mark from expense e where ${REACH}
 AND ($5::uuid IS NULL OR e.job=$5) AND ($6::uuid IS NULL OR e.purchase=$6) AND ($7::uuid IS NULL OR e.provider=$7)
 AND ($8::uuid IS NULL OR e.category=$8) AND ($9::uuid IS NULL OR e.evidence=$9) AND ($10::text IS NULL OR e.state=$10)
 AND ($11::timestamptz IS NULL OR e.updated_at>$11)
 AND ($12::timestamptz IS NULL OR (e.updated_at,e.id)>($12,$13::uuid))
 ORDER BY e.updated_at,e.id LIMIT $14`,
      [
        ...args(r, self),
        f.job ?? null,
        f.purchase ?? null,
        f.provider ?? null,
        f.category ?? null,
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
  async find(id: string, self: string, r: Parameters<ExpensePort['find']>[2]) {
    const row = (
      await this.db.query(`select ${COLS} from expense e where e.id=$5 AND ${REACH}`, [
        ...args(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  create(i: Parameters<ExpensePort['create']>[0]) {
    const scope = 'post_expenses',
      v = i.value
    return stopping<ExpenseDone>(this.db, async (m) => {
      const a = args(i.reach, i.principal)
      // Attribution: a job the caller reaches, and a purchase that agrees with it.
      let job = v.job ?? null,
        provider = v.provider ?? null
      let purchase: { id: string; kind: string; job: string | null; provider: string } | undefined
      if (v.purchase) {
        purchase = (
          await m.query(
            `select p.id,p.kind,p.job,p.provider from purchase p where p.id=$5 AND ($1::boolean
 OR (p.job IS NOT NULL AND exists(select 1 from job j where j.id=p.job AND ${JOB}))
 OR ($2::boolean AND p.job IS NULL AND p.department=(select department from staff where actor=$4)))`,
            [...a, v.purchase],
          )
        )[0]
        if (!purchase) throw stop('not_found')
        if (purchase.kind === 'internal' && job) throw stop('internal_purchase')
        if (purchase.job && job && purchase.job !== job) throw stop('mismatch')
        if (provider && provider !== purchase.provider) throw stop('mismatch')
        job = purchase.job ?? job
        provider = purchase.provider
      }
      if (job && !purchase?.job) {
        const ok = await m.query(`select 1 from job j where j.id=$5 AND ($1::boolean OR ${JOB})`, [
          ...a,
          job,
        ])
        if (!ok.length) throw stop('not_found')
      }
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (Date.parse(v.incurred) > Date.now() + 60_000) throw stop('future')
      if (
        !(
          await m.query(`select 1 from lookup where id=$1 AND family=$2 AND active`, [
            v.category,
            EXPENSE_CATEGORY_FAMILY,
          ])
        ).length
      )
        throw stop('bad_category')
      if (
        provider &&
        !(await m.query('select 1 from provider where id=$1 AND active', [provider])).length
      )
        throw stop('bad_provider')
      if (
        v.evidence &&
        !(
          await m.query(`select 1 from asset where id=$1 AND owner=$2 AND state='clean'`, [
            v.evidence,
            i.principal,
          ])
        ).length
      )
        throw stop('bad_asset')
      if (
        v.document &&
        (
          await m.query(
            `select 1 from expense where lower(payee)=lower($1) AND document=$2 AND amount=$3 AND state<>'void'`,
            [v.payee, v.document, v.amount],
          )
        ).length
      )
        throw stop('duplicate')
      await m.query(
        `insert into expense(id,job,purchase,provider,payee,category,amount,incurred,due,document,evidence,state)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'draft')`,
        [
          i.id,
          job,
          v.purchase ?? null,
          provider,
          v.payee,
          v.category,
          v.amount,
          v.incurred,
          v.due ?? null,
          v.document ?? null,
          v.evidence ?? null,
        ],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'expense_create','expense',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.principal,
          i.id,
          JSON.stringify({ job, purchase: v.purchase ?? null, amount: v.amount, category: v.category }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: i.id,
        version: 1,
        state: 'draft',
        correlation: i.correlation,
        related: job ? [job] : undefined,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  act(i: Parameters<ExpensePort['act']>[0]) {
    const scope = `post_expenses_id_${i.action}`
    return stopping<ExpenseDone>(this.db, async (m) => {
      const e = (
        await m.query(
          `select e.id,e.version,e.state,e.payee,e.document,e.amount,e.evidence from expense e
 where e.id=$5 AND ${REACH} for update of e`,
          [...args(i.reach, i.principal), i.id],
        )
      )[0]
      if (!e) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (e.version !== i.version) throw stop('stale')
      let next: string
      if (i.action === 'dispute') {
        if (e.state !== 'draft') throw stop('not_draft')
        next = 'disputed'
      } else if (i.action === 'void') {
        if (e.state === 'void') throw stop('void')
        if (e.state === 'approved') throw stop('approved')
        next = 'void'
      } else {
        if (!['draft', 'disputed'].includes(e.state)) throw stop('not_open')
        // Recognition needs clean proof, and the same payment is recognised once.
        if (
          !e.evidence ||
          !(await m.query(`select 1 from asset where id=$1 AND state='clean'`, [e.evidence])).length
        )
          throw stop('no_evidence')
        const twin = await m.query(
          `select 1 from expense where id<>$1 AND state='approved'
 AND (evidence=$2 OR ($3::text IS NOT NULL AND document=$3 AND lower(payee)=lower($4) AND amount=$5)) limit 1`,
          [e.id, e.evidence, e.document, e.payee, e.amount],
        )
        if (twin.length) throw stop('duplicate_recognition')
        next = 'approved'
      }
      await m.query(`update expense set state=$2,version=version+1,updated_at=now() where id=$1`, [
        e.id,
        next,
      ])
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,correlation,occurred)
 values($1,$2,$3,'expense',$4,$5,$6,$7,now())`,
        [
          randomUUID(),
          i.principal,
          'expense_' + i.action,
          e.id,
          JSON.stringify({ state: e.state }),
          JSON.stringify({ state: next, reason: i.reason ?? null }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: e.id,
        version: e.version + 1,
        state: next,
        correlation: i.correlation,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
