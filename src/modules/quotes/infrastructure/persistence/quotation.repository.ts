import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { ActOutcome, QuotationPort } from '../../application/ports/quotation.port'
import { NEEDS_ESTIMATE } from '../../domain/rules/quote.rules'
import { digestOf, PENDING_STATES, type QuotationRecord } from '../../domain/rules/quotation.rules'
import { JOB_RULE, reachArgs } from './quote-reach.repository'

type Burn = { outcome: string; burn?: string }
const stop = (outcome: string, burn?: string) => new Stop<Burn>({ outcome, burn })
const ISO = (c: string, as: string) =>
  `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') ${as}`
const COLUMNS = `q.id,q.version,q.ref,q.job,q.revision,q.previous,q.kind,q.policy,q.offer,${ISO('q.expires', 'expires')},
 ${ISO('q.issued', 'issued')},q.terms,q.currency,q.cost_basis,q.fixed,q.rate,q.minimum,q.company_fee,q.discount,q.total,
 q.deposit,q.digest,q.state`
const n = (v: unknown) => Number(v)
const recordOf = (r: Record<string, unknown>): QuotationRecord => ({
  id: r.id as string,
  version: r.version as number,
  ref: r.ref as string,
  job: r.job as string,
  revision: r.revision as number,
  previous: r.previous as string | null,
  kind: r.kind as string,
  policy: r.policy as string,
  offer: r.offer as string | null,
  expires: r.expires as string,
  issued: r.issued as string | null,
  terms: r.terms as string,
  currency: (r.currency as string).trim(),
  cost_basis: n(r.cost_basis),
  fixed: n(r.fixed),
  rate: r.rate as string,
  minimum: n(r.minimum),
  company_fee: n(r.company_fee),
  discount: n(r.discount),
  total: n(r.total),
  deposit: n(r.deposit),
  digest: r.digest as string | null,
  state: r.state as string,
})

type Locked = { id: string; version: number; state: string; job: string; ref: string; revision: number }

export class QuotationRepository implements QuotationPort {
  constructor(private readonly db: DataSource) {}

  async list(
    f: Parameters<QuotationPort['list']>[0],
    p: Parameters<QuotationPort['list']>[1],
    self: string,
    r: Parameters<QuotationPort['list']>[3],
  ) {
    const rows = await this.db.query(
      `select ${COLUMNS},${ISO('q.updated_at', 'mark')} from quotation q join job j ON j.id=q.job
 where ${JOB_RULE}
 AND ($5::uuid IS NULL OR q.job=$5) AND ($6::uuid IS NULL OR q.previous=$6) AND ($7::uuid IS NULL OR q.policy=$7)
 AND ($8::uuid IS NULL OR q.offer=$8) AND ($9::text IS NULL OR q.state=$9)
 AND ($10::timestamptz IS NULL OR q.updated_at>$10)
 AND ($11::timestamptz IS NULL OR (q.updated_at,q.id)>($11,$12::uuid))
 ORDER BY q.updated_at,q.id LIMIT $13`,
      [
        ...reachArgs(r, self),
        f.job ?? null,
        f.previous ?? null,
        f.policy ?? null,
        f.offer ?? null,
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map((x: Record<string, unknown>) => ({ ...recordOf(x), mark: x.mark as string }))
  }

  async read(id: string, self: string, r: Parameters<QuotationPort['read']>[2]) {
    const rows = await this.db.query(
      `select ${COLUMNS} from quotation q join job j ON j.id=q.job where q.id=$5 AND ${JOB_RULE}`,
      [...reachArgs(r, self), id],
    )
    return rows[0] ? recordOf(rows[0]) : null
  }

  async publication(id: string, self: string, r: Parameters<QuotationPort['publication']>[2]) {
    const rows = await this.db.query(
      `select q.id,q.job,q.revision,q.state,${ISO('q.expires', 'expires')} from quotation q join job j ON j.id=q.job
 where q.id=$5 AND ${JOB_RULE}`,
      [...reachArgs(r, self), id],
    )
    return rows[0] ?? null
  }

  async customerView(id: string, principal: string) {
    // Only what was issued to the customer is visible, and only to the owner of the job.
    const q = (
      await this.db.query(
        `select q.id,q.ref,q.job,q.revision,q.kind,${ISO('q.expires', 'expires')},q.terms,q.currency,q.total,q.deposit,
 q.digest,q.state from quotation q join job j ON j.id=q.job join customer c ON c.id=j.owner
 where q.id=$1 AND c.actor=$2 AND q.issued IS NOT NULL AND q.state in ('published','accepted','declined','expired')`,
        [id, principal],
      )
    )[0]
    if (!q) return null
    // No cost, fee, discount, work order or provider leaves with the lines.
    const lines = await this.db.query(
      `select kind,description,qty,unit,selling,total,brand,condition,warranty from quote_line where quote=$1 order by id`,
      [id],
    )
    return {
      ...q,
      currency: q.currency.trim(),
      total: n(q.total),
      deposit: n(q.deposit),
      lines: lines.map((l: Record<string, unknown>) => ({
        ...l,
        qty: n(l.qty),
        selling: n(l.selling),
        total: n(l.total),
      })),
      evidence: [],
    }
  }

  private async lock(m: EntityManager, sql: string, args: unknown[]): Promise<Locked> {
    const q = (await m.query(sql, args))[0]
    if (!q) throw stop('not_found')
    return q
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
 values($1,$2,$3,'quotation',$4,$5,$6,now())`,
      [randomUUID(), actor, action, target, JSON.stringify(data), correlation],
    )
  }
  private async setState(m: EntityManager, id: string, state: string, extra = '') {
    await m.query(
      `update quotation set state=$2,version=version+1,updated_at=now()${extra} where id=$1`,
      [id, state],
    )
  }

  act(i: Parameters<QuotationPort['act']>[0]): Promise<ActOutcome> {
    const a = i.action,
      scope = `post_quotations_id_${a.type}`
    return stopping<ActOutcome>(this.db, async (m) => {
      const q = (
        await m.query(
          `select q.*,${ISO('q.expires', 'expires_at')},q.expires<=now() past from quotation q join job j ON j.id=q.job
 where q.id=$5 AND ${JOB_RULE} for update of q`,
          [...reachArgs(i.reach, i.principal), i.id],
        )
      )[0]
      if (!q) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (a.type !== 'expire' && q.version !== i.version) throw stop('stale')
      const done = async (state: string, version: number, related = [q.job]) => {
        const receipt: Receipt = { id: i.id, version, state, correlation: i.correlation, related }
        await saveReceipt(m, scope, i.key, receipt)
        return { outcome: 'done', receipt } as const
      }
      const successor = async () =>
        (await m.query(`select 1 from quotation where previous=$1 limit 1`, [q.id])).length > 0

      if (a.type === 'expire') {
        // Expiry is a fact of the clock: asking again after it happened changes nothing.
        if (q.state === 'expired') return done('expired', q.version)
        if (!PENDING_STATES.includes(q.state)) throw stop('not_actionable')
        if (!q.past) throw stop('not_due')
        await this.setState(m, q.id, 'expired')
        await this.audit(m, i.principal, 'quote_expire', q.id, { from: q.state }, i.correlation)
        return done('expired', q.version + 1)
      }
      if (a.type === 'invalidate') {
        if (!PENDING_STATES.includes(q.state)) throw stop('not_actionable')
        await this.setState(m, q.id, 'invalidated')
        await this.audit(
          m,
          i.principal,
          'quote_invalidate',
          q.id,
          { from: q.state, reason: a.reason },
          i.correlation,
        )
        return done('invalidated', q.version + 1)
      }

      const from = {
        submit: ['draft'],
        review: ['review'],
        publish: ['approved'],
        discount: PENDING_STATES,
      }[a.type]
      if (!from.includes(q.state)) throw stop('not_actionable')
      if (await successor()) throw stop('superseded')
      if (q.past && !(a.type === 'review' && a.decision === 'return')) throw stop('expired')

      if (a.type === 'submit') {
        const lines = await m.query(`select distinct work from quote_line where quote=$1`, [q.id])
        if (!lines.length) throw stop('no_lines')
        if (NEEDS_ESTIMATE.includes(q.kind)) {
          const ok = await m.query(
            `select distinct work from diagnosis where work=any($1) AND state='validated'`,
            [lines.map((l: { work: string }) => l.work)],
          )
          if (ok.length !== lines.length) throw stop('no_estimate')
        }
        await this.setState(m, q.id, 'review')
        await this.audit(m, i.principal, 'quote_submit', q.id, { revision: q.revision }, i.correlation)
        return done('review', q.version + 1)
      }
      if (a.type === 'review') {
        const state = a.decision === 'approve' ? 'approved' : 'draft'
        await this.setState(m, q.id, state)
        await this.audit(
          m,
          i.principal,
          'quote_review',
          q.id,
          { decision: a.decision, reason: a.reason ?? null },
          i.correlation,
        )
        return done(state, q.version + 1)
      }
      if (a.type === 'publish') {
        const lines = await m.query(
          `select work,part,kind,description,qty::text qty,unit,selling::text selling,discount::text discount,fee::text fee,
 total::text total,brand,condition,warranty from quote_line where quote=$1 order by id`,
          [q.id],
        )
        if (!lines.length) throw stop('no_lines')
        const frozen = {
          id: q.id,
          ref: q.ref,
          job: q.job,
          revision: q.revision,
          previous: q.previous,
          kind: q.kind,
          policy: q.policy,
          offer: q.offer,
          expires: q.expires_at,
          terms: q.terms,
          currency: q.currency.trim(),
          cost_basis: n(q.cost_basis),
          fixed: n(q.fixed),
          rate: q.rate,
          minimum: n(q.minimum),
          company_fee: n(q.company_fee),
          discount: n(q.discount),
          total: n(q.total),
          deposit: n(q.deposit),
        }
        const digest = digestOf(frozen, lines)
        await m.query(
          `update quotation set state='published',digest=$2,issued=now(),version=version+1,updated_at=now() where id=$1`,
          [q.id, digest],
        )
        await this.audit(
          m,
          i.principal,
          'quote_publish',
          q.id,
          { revision: q.revision, digest },
          i.correlation,
        )
        return done('published', q.version + 1)
      }

      // Discount: Super Admin approval of an amount creates the next revision, approved, and replaces this one.
      const total = BigInt(q.total)
      if (BigInt(a.amount) > total) throw stop('discount_too_high')
      const after = total - BigInt(a.amount)
      if (BigInt(q.deposit) > after) throw stop('deposit_too_high')
      const id = randomUUID()
      await m.query(
        `insert into quotation(id,job,ref,revision,previous,kind,policy,offer,expires,terms,currency,cost_basis,fixed,rate,
 minimum,company_fee,discount,total,deposit,state)
 select $2,job,ref,revision+1,id,kind,policy,offer,expires,terms,currency,cost_basis,fixed,rate,minimum,company_fee,
 discount+$3::bigint,total-$3::bigint,deposit,'approved' from quotation where id=$1`,
        [q.id, id, String(a.amount)],
      )
      await m.query(
        `insert into quote_line(id,quote,work,part,kind,description,qty,unit,cost,selling,discount,fee,total,brand,condition,warranty)
 select gen_random_uuid(),$2,work,part,kind,description,qty,unit,cost,selling,discount,fee,total,brand,condition,warranty
 from quote_line where quote=$1`,
        [q.id, id],
      )
      if (['review', 'approved', 'published'].includes(q.state))
        await this.setState(m, q.id, 'invalidated')
      await this.audit(
        m,
        i.principal,
        'quote_discount',
        id,
        { previous: q.id, amount: a.amount, reason: a.reason, total: after.toString() },
        i.correlation,
      )
      return this.fresh(m, scope, i, id, q.job, q.id)
    })
  }
  /** The receipt of a discount names the new revision, not the one it replaced. */
  private async fresh(
    m: EntityManager,
    scope: string,
    i: { key: string; correlation: string },
    id: string,
    job: string,
    previous: string,
  ) {
    const receipt: Receipt = {
      id,
      version: 1,
      state: 'approved',
      correlation: i.correlation,
      related: [job, previous],
    }
    await saveReceipt(m, scope, i.key, receipt)
    return { outcome: 'done', receipt } as const
  }

  /** The customer's published quotation, locked. Someone else's looks the same as a missing one. */
  private mine(m: EntityManager, id: string, principal: string) {
    return this.lock(
      m,
      `select q.id,q.version,q.state,q.job,q.ref,q.revision,q.digest,q.expires<=now() past,c.id customer
 from quotation q join job j ON j.id=q.job join customer c ON c.id=j.owner where q.id=$1 AND c.actor=$2 for update of q`,
      [id, principal],
    ) as Promise<Locked & { digest: string | null; past: boolean; customer: string }>
  }

  async accept(i: Parameters<QuotationPort['accept']>[0]): Promise<ActOutcome> {
    const scope = 'post_quotations_id_accept'
    const out = await stopping<ActOutcome & { burn?: string }>(this.db, async (m) => {
      const q = await this.mine(m, i.id, i.principal)
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (q.state !== 'published' || !q.digest) throw stop('not_actionable')
      if (q.revision !== i.revision) throw stop('stale_revision')
      if (q.digest !== i.digest) throw stop('digest_mismatch')
      if (q.past) throw stop('expired')
      // The code must have been issued for this quotation, this revision and this digest, to this customer.
      const ch = (
        await m.query(
          `select id,code_hash from challenge where id=$1 AND purpose='quote' AND target=$2 AND actor=$3 AND revision=$4
 AND digest=$5 AND consumed_at IS NULL AND expires_at>now() AND attempts<5 for update`,
          [i.challenge, q.id, i.principal, q.revision, q.digest],
        )
      )[0]
      if (!ch) throw stop('invalid_code')
      if (!i.matches(ch.id, ch.code_hash)) throw stop('invalid_code', ch.id)
      await m.query(
        `update challenge set consumed_at=now(),updated_at=now(),version=version+1 where id=$1`,
        [ch.id],
      )
      await m.query(
        `insert into quote_acceptance(id,quote,customer,challenge,digest,accepted) values($1,$2,$3,$4,$5,now())`,
        [randomUUID(), q.id, q.customer, ch.id, q.digest],
      )
      await this.setState(m, q.id, 'accepted')
      await this.audit(
        m,
        i.principal,
        'quote_accept',
        q.id,
        { revision: q.revision, digest: q.digest },
        i.correlation,
      )
      const receipt: Receipt = {
        id: q.id,
        version: q.version + 1,
        state: 'accepted',
        correlation: i.correlation,
        related: [q.job],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
    // A wrong code burns an attempt even though the request itself rolled back.
    const burn = (out as Burn).burn
    if (burn)
      await this.db.query(
        `update challenge set attempts=attempts+1,updated_at=now(),version=version+1 where id=$1`,
        [burn],
      )
    return out
  }

  decline(i: Parameters<QuotationPort['decline']>[0]): Promise<ActOutcome> {
    const scope = 'post_quotations_id_decline'
    return stopping<ActOutcome>(this.db, async (m) => {
      const q = await this.mine(m, i.id, i.principal)
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (q.state !== 'published') throw stop('not_actionable')
      if (q.revision !== i.revision) throw stop('stale_revision')
      if (q.past) throw stop('expired')
      await this.setState(m, q.id, 'declined')
      await this.audit(
        m,
        i.principal,
        'quote_decline',
        q.id,
        { revision: q.revision, reason: i.reason ?? null },
        i.correlation,
      )
      const receipt: Receipt = {
        id: q.id,
        version: q.version + 1,
        state: 'declined',
        correlation: i.correlation,
        related: [q.job],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
