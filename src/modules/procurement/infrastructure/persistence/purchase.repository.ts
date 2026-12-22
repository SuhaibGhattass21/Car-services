import { randomUUID } from 'node:crypto'
import type { EntityManager, DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { ManagerView, PurchaseOutcome, PurchasePort } from '../../application/ports/purchase.port'
import { totalOf, type OrderLine, type PurchaseRecord } from '../../domain/rules/purchase.rules'
import { JOB_RULE, PURCHASE_RULE, reachArgs } from './purchase-reach.repository'

const stop = (outcome: string) => new Stop<PurchaseOutcome>({ outcome })
const dec4 = (n: bigint) => `${n / 10_000n}.${(n % 10_000n).toString().padStart(4, '0')}`
const COLUMNS = `p.id,p.version,p.ref,p.kind,p.job,p.department,p.provider,p.location,p.terms,p.total,p.revision,p.state`
const FROM = `purchase p left join job j ON j.id=p.job`
const recordOf = (r: Record<string, unknown>): PurchaseRecord => ({
  id: r.id as string,
  version: r.version as number,
  ref: r.ref as string,
  kind: r.kind as 'job' | 'internal',
  job: r.job as string | null,
  department: r.department as string | null,
  provider: r.provider as string,
  location: r.location as string,
  terms: r.terms as string,
  total: Number(r.total),
  revision: r.revision as number,
  state: r.state as string,
})
const OPEN_JOB = ['confirmed', 'active']

export class PurchaseRepository implements PurchasePort {
  constructor(private readonly db: DataSource) {}

  async list(
    f: Parameters<PurchasePort['list']>[0],
    p: Parameters<PurchasePort['list']>[1],
    self: string,
    r: Parameters<PurchasePort['list']>[3],
  ) {
    const rows = await this.db.query(
      `select ${COLUMNS},to_char(p.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') mark from ${FROM}
 where ${PURCHASE_RULE}
 AND ($5::uuid IS NULL OR p.job=$5) AND ($6::uuid IS NULL OR p.department=$6) AND ($7::uuid IS NULL OR p.provider=$7)
 AND ($8::text IS NULL OR p.state=$8)
 AND ($9::timestamptz IS NULL OR p.updated_at>$9)
 AND ($10::timestamptz IS NULL OR (p.updated_at,p.id)>($10,$11::uuid))
 ORDER BY p.updated_at,p.id LIMIT $12`,
      [
        ...reachArgs(r, self),
        f.job ?? null,
        f.department ?? null,
        f.provider ?? null,
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map((x: Record<string, unknown>) => ({ ...recordOf(x), mark: x.mark as string }))
  }

  async read(id: string, self: string, r: Parameters<PurchasePort['read']>[2]) {
    const rows = await this.db.query(
      `select ${COLUMNS} from ${FROM} where p.id=$5 AND ${PURCHASE_RULE}`,
      [...reachArgs(r, self), id],
    )
    return rows[0] ? recordOf(rows[0]) : null
  }

  async managerView(id: string, self: string, r: Parameters<PurchasePort['managerView']>[2]) {
    const p = await this.read(id, self, r)
    if (!p) return null
    // The manager sees each order next to the approved line it rests on.
    const lines = await this.db.query(
      `select pl.id,pl.description,pl.qty,pl.unit,pl.cost,pl.quote_line,ql.qty approved_qty,ql.cost approved_cost
 from purchase_line pl left join quote_line ql ON ql.id=pl.quote_line where pl.purchase=$1 order by pl.id`,
      [id],
    )
    const view: ManagerView = {
      id: p.id,
      kind: p.kind,
      provider: p.provider,
      job: p.job,
      department: p.department,
      state: p.state,
      total: p.total,
      revision: p.revision,
      lines: lines.map((l: Record<string, unknown>) => ({
        ...l,
        qty: Number(l.qty),
        cost: Number(l.cost),
        approved_qty: l.approved_qty === null ? null : Number(l.approved_qty),
        approved_cost: l.approved_cost === null ? null : Number(l.approved_cost),
      })),
    }
    return view
  }

  /** Every job line must rest on a line of an accepted quotation of the same job. */
  private async linesRest(m: EntityManager, job: string, lines: OrderLine[]) {
    const ids = [...new Set(lines.map((l) => l.quote_line!))]
    const ok = await m.query(
      `select l.id from quote_line l join quotation q ON q.id=l.quote where l.id=any($1) AND q.job=$2 AND q.state='accepted'`,
      [ids, job],
    )
    return ok.length === ids.length
  }
  private async writeLines(m: EntityManager, purchase: string, lines: OrderLine[]) {
    for (const l of lines)
      await m.query(
        `insert into purchase_line(id,purchase,quote_line,description,qty,unit,cost,created_at) values($1,$2,$3,$4,$5,$6,$7,clock_timestamp())`,
        [
          randomUUID(),
          purchase,
          l.quote_line ?? null,
          l.description,
          dec4(l.qty),
          l.unit,
          String(l.cost),
        ],
      )
  }
  private async audit(
    m: EntityManager,
    actor: string,
    action: string,
    target: string,
    data: unknown,
    correlation: string,
  ) {
    await m.query(
      `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,$3,'purchase',$4,$5,$6,now())`,
      [randomUUID(), actor, action, target, JSON.stringify(data), correlation],
    )
  }

  create(i: Parameters<PurchasePort['create']>[0]): Promise<PurchaseOutcome> {
    const scope = 'post_purchases',
      v = i.value
    return stopping<PurchaseOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (v.kind === 'job') {
        const j = (
          await m.query(`select j.id,j.state from job j where j.id=$5 AND ${JOB_RULE}`, [
            ...reachArgs(i.reach, i.principal),
            v.job,
          ])
        )[0]
        if (!j) throw stop('job_not_found')
        if (!OPEN_JOB.includes(j.state)) throw stop('job_not_open')
        if (!(await this.linesRest(m, j.id, v.lines))) throw stop('invalid_line')
      } else {
        // Company expenses are bought for the caller's own department, unless the grant is organization-wide.
        const d = (
          await m.query(
            `select d.id from department d where d.id=$3 AND ($1::boolean OR ($2::boolean AND
 d.id=(select department from staff where actor=$4)))`,
            [i.reach.all, i.reach.department, v.department, i.principal],
          )
        )[0]
        if (!d) throw stop('invalid_department')
      }
      const prov = (
        await m.query(`select id from provider where id=$1 AND kind='supplier' AND active`, [v.provider])
      )[0]
      if (!prov) throw stop('invalid_provider')
      const id = randomUUID(),
        ref = 'PO-' + randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase(),
        total = totalOf(v.lines)
      await m.query(
        `insert into purchase(id,ref,kind,job,department,provider,location,terms,total,revision,state)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,1,'draft')`,
        [
          id,
          ref,
          v.kind,
          v.job ?? null,
          v.department ?? null,
          v.provider,
          v.location,
          v.terms,
          total.toString(),
        ],
      )
      await this.writeLines(m, id, v.lines)
      await this.audit(
        m,
        i.principal,
        'purchase_create',
        id,
        { ref, kind: v.kind, lines: v.lines.length, total: total.toString() },
        i.correlation,
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'draft',
        correlation: i.correlation,
        related: [v.provider, (v.job ?? v.department)!],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }

  act(i: Parameters<PurchasePort['act']>[0]): Promise<PurchaseOutcome> {
    const a = i.action,
      scope = `post_purchases_id_${a.type}`
    return stopping<PurchaseOutcome>(this.db, async (m) => {
      const p = (
        await m.query(
          `select p.*,j.state job_state from ${FROM} where p.id=$5 AND ${PURCHASE_RULE} for update of p`,
          [...reachArgs(i.reach, i.principal), i.id],
        )
      )[0]
      if (!p) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (p.version !== i.version) throw stop('stale')
      const move = async (state: string, extra = '', args: unknown[] = []) => {
        await m.query(
          `update purchase set state=$2,version=version+1,updated_at=now()${extra} where id=$1`,
          [p.id, state, ...args],
        )
        const receipt: Receipt = {
          id: p.id,
          version: p.version + 1,
          state,
          correlation: i.correlation,
          related: [p.provider, p.job ?? p.department],
        }
        await saveReceipt(m, scope, i.key, receipt)
        return { outcome: 'done', receipt } as PurchaseOutcome
      }
      const jobOpen = () => p.kind !== 'job' || OPEN_JOB.includes(p.job_state)

      if (a.type === 'cancel') {
        if (p.state !== 'draft') throw stop('not_actionable')
        await this.audit(m, i.principal, 'purchase_cancel', p.id, { reason: a.reason }, i.correlation)
        return move('cancelled')
      }
      if (a.type === 'close') {
        if (!['ordered', 'partial', 'received'].includes(p.state)) throw stop('not_actionable')
        if (p.state !== 'received' && !a.reason) throw stop('reason_required')
        await this.audit(
          m,
          i.principal,
          'purchase_close',
          p.id,
          { from: p.state, reason: a.reason ?? null },
          i.correlation,
        )
        return move('closed')
      }
      if (a.type === 'revise') {
        if (!['draft', 'approved'].includes(p.state)) throw stop('not_actionable')
        if (!jobOpen()) throw stop('job_not_open')
        if (p.kind === 'job') {
          if (a.lines.some((l) => !l.quote_line) || !(await this.linesRest(m, p.job, a.lines)))
            throw stop('invalid_line')
        } else if (a.lines.some((l) => l.quote_line)) throw stop('invalid_line')
        // Lines are never deleted: the n-th line replaces the n-th one and extra lines are added.
        const had = await m.query(
          `select id from purchase_line where purchase=$1 order by created_at,id`,
          [p.id],
        )
        if (a.lines.length < had.length) throw stop('lines_removed')
        for (const [n, l] of a.lines.entries()) {
          if (n >= had.length) {
            await this.writeLines(m, p.id, [l])
            continue
          }
          await m.query(
            `update purchase_line set quote_line=$2,description=$3,qty=$4,unit=$5,cost=$6,version=version+1,updated_at=now() where id=$1`,
            [had[n].id, l.quote_line ?? null, l.description, dec4(l.qty), l.unit, String(l.cost)],
          )
        }
        const total = totalOf(a.lines)
        await this.audit(
          m,
          i.principal,
          'purchase_revise',
          p.id,
          { revision: p.revision + 1, from: p.state, total: total.toString(), reason: a.reason },
          i.correlation,
        )
        // A changed cost needs a new review.
        return move('draft', ',revision=revision+1,total=$3', [total.toString()])
      }
      if (a.type === 'authorize') {
        if (p.state !== 'draft') throw stop('not_actionable')
        if (!jobOpen()) throw stop('job_not_open')
        if (p.kind === 'job') {
          const rows = await m.query(
            `select pl.qty,pl.cost,ql.qty qq,ql.cost qc,
 (select coalesce(sum(o.qty),0) from purchase_line o join purchase op ON op.id=o.purchase
  where o.quote_line=pl.quote_line AND o.purchase<>pl.purchase AND op.state not in ('draft','cancelled')) used
 from purchase_line pl join quote_line ql ON ql.id=pl.quote_line where pl.purchase=$1`,
            [p.id],
          )
          // Every line stays inside the cost and quantity the customer approved.
          if (rows.some((r: { cost: string; qc: string }) => BigInt(r.cost) > BigInt(r.qc)))
            throw stop('cost_overrun')
          if (
            rows.some(
              (r: { qty: string; qq: string; used: string }) =>
                Number(r.qty) + Number(r.used) > Number(r.qq) + 1e-9,
            )
          )
            throw stop('qty_overrun')
        }
        await this.audit(
          m,
          i.principal,
          'purchase_authorize',
          p.id,
          { revision: p.revision },
          i.correlation,
        )
        return move('approved')
      }
      // order
      if (p.state !== 'approved') throw stop('not_actionable')
      if (!jobOpen()) throw stop('job_not_open')
      if (p.kind === 'job') {
        const quotes = await m.query(
          `select distinct q.id,q.state,q.deposit from purchase_line pl join quote_line ql ON ql.id=pl.quote_line
 join quotation q ON q.id=ql.quote where pl.purchase=$1`,
          [p.id],
        )
        if (quotes.some((q: { state: string }) => q.state !== 'accepted'))
          throw stop('quote_not_accepted')
        for (const q of quotes) {
          const paid = (
            await m.query(
              `select coalesce(sum(a.amount),0) paid from allocation a join payment pay ON pay.id=a.payment
 where a.quote=$1 AND a.reversed_by IS NULL AND pay.state='verified'`,
              [q.id],
            )
          )[0].paid
          if (BigInt(paid) < BigInt(q.deposit)) throw stop('deposit_unpaid')
        }
      }
      await this.audit(m, i.principal, 'purchase_order', p.id, { total: String(p.total) }, i.correlation)
      return move('ordered')
    })
  }
}
