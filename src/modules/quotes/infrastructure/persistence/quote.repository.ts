import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { CreateQuoteOutcome, QuotePort } from '../../application/ports/quote.port'
import { priceQuote, pricingPolicyOf } from '../../domain/rules/pricing.rules'
import { NEEDS_ESTIMATE } from '../../domain/rules/quote.rules'
import { JOB_RULE, reachArgs } from './quote-reach.repository'

const stop = (outcome: string) => new Stop<CreateQuoteOutcome>({ outcome })
/** Ten-thousandths as a decimal text with four places. */
const dec4 = (n: bigint) => `${n / 10_000n}.${(n % 10_000n).toString().padStart(4, '0')}`
const dec8 = (n: bigint) => `${n / 100_000_000n}.${(n % 100_000_000n).toString().padStart(8, '0')}`
const USABLE_OFFERS = ['approved', 'published', 'accepted']

export class QuoteRepository implements QuotePort {
  constructor(private readonly db: DataSource) {}
  create(i: Parameters<QuotePort['create']>[0]) {
    const scope = 'post_jobs_id_quotes',
      v = i.value
    return stopping<CreateQuoteOutcome>(this.db, async (m) => {
      const j = (
        await m.query(
          `select j.id,j.version,j.state,j.request from job j where j.id=$5 AND ${JOB_RULE} for update of j`,
          [...reachArgs(i.reach, i.principal), i.job],
        )
      )[0]
      if (!j) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (j.version !== i.version) throw stop('stale')
      if (!['confirmed', 'active'].includes(j.state)) throw stop('job_not_open')

      const pol = (await m.query(`select state,"values" from policy where id=$1`, [v.policy]))[0]
      const policy = pol && pol.state === 'approved' ? pricingPolicyOf(pol.values) : null
      if (!policy) throw stop('invalid_policy')
      if (policy === 'rounding') throw stop('unsupported_rounding')

      // The work orders and parts the lines rest on.
      const works = [...new Set(v.lines.map((l) => l.work))]
      const wrows = await m.query(`select id,state from work_order where id=any($1) AND job=$2`, [
        works,
        j.id,
      ])
      if (wrows.length !== works.length) throw stop('invalid_work')
      if (wrows.some((w: { state: string }) => ['completed', 'cancelled'].includes(w.state)))
        throw stop('work_closed')
      const parts = [...new Set(v.lines.flatMap((l) => (l.part ? [l.part] : [])))]
      if (parts.length) {
        const prows = (await m.query(`select id,work from part_request where id=any($1)`, [parts])) as {
          id: string
          work: string
        }[]
        const owner = new Map(prows.map((p) => [p.id, p.work]))
        if (v.lines.some((l) => l.part && owner.get(l.part) !== l.work)) throw stop('invalid_part')
      }
      if (NEEDS_ESTIMATE.includes(v.kind)) {
        const ok = await m.query(
          `select distinct work from diagnosis where work=any($1) AND state='validated'`,
          [works],
        )
        if (ok.length !== works.length) throw stop('no_estimate')
      }
      if (v.offer) {
        const o = (await m.query(`select request,state from fee_offer where id=$1`, [v.offer]))[0]
        if (!o || o.request !== j.request || !USABLE_OFFERS.includes(o.state))
          throw stop('invalid_offer')
      }
      if (Date.parse(v.expires) <= Date.now()) throw stop('invalid_expiry')

      // A revision replaces the latest version of its quotation.
      let ref = 'QT-' + randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase(),
        revision = 1,
        before: { id: string; state: string } | null = null
      if (v.previous) {
        const p = (
          await m.query(`select id,job,ref,revision,kind,state from quotation where id=$1 for update`, [
            v.previous,
          ])
        )[0]
        if (!p || p.job !== j.id) throw stop('invalid_previous')
        if (p.kind !== v.kind) throw stop('kind_mismatch')
        if (p.state === 'accepted') throw stop('previous_accepted')
        if ((await m.query(`select 1 from quotation where previous=$1 limit 1`, [p.id])).length > 0)
          throw stop('previous_superseded')
        ref = p.ref
        revision = p.revision + 1
        before = { id: p.id, state: p.state }
      }

      const priced = priceQuote(
        policy,
        v.lines.map((l) => ({
          kind: l.kind,
          qty: l.qty,
          cost: BigInt(l.cost),
          selling: BigInt(l.selling),
          discount: BigInt(l.discount),
          fee: BigInt(l.fee),
        })),
      )
      if (BigInt(v.deposit) > priced.total) throw stop('deposit_too_high')

      const id = randomUUID()
      await m.query(
        `insert into quotation(id,job,ref,revision,previous,kind,policy,offer,expires,terms,currency,cost_basis,fixed,rate,minimum,
 company_fee,discount,total,deposit,state)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'EGP',$11,$12,$13,$14,$15,$16,$17,$18,'draft')`,
        [
          id,
          j.id,
          ref,
          revision,
          v.previous ?? null,
          v.kind,
          v.policy,
          v.offer ?? null,
          v.expires,
          v.terms,
          priced.costBasis.toString(),
          policy.fixed.toString(),
          dec8(policy.rate),
          policy.minimum.toString(),
          priced.companyFee.toString(),
          priced.discount.toString(),
          priced.total.toString(),
          String(v.deposit),
        ],
      )
      for (const [n, l] of v.lines.entries())
        await m.query(
          `insert into quote_line(id,quote,work,part,kind,description,qty,unit,cost,selling,discount,fee,total,brand,condition,warranty)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
          [
            randomUUID(),
            id,
            l.work,
            l.part ?? null,
            l.kind,
            l.description,
            dec4(l.qty),
            l.unit,
            String(l.cost),
            String(l.selling),
            String(l.discount),
            String(l.fee),
            priced.lines[n].total.toString(),
            l.brand ?? null,
            l.condition ?? null,
            l.warranty ?? null,
          ],
        )
      // Pending versions no longer stand once a newer one is written.
      let invalidated = false
      if (before && ['review', 'approved', 'published'].includes(before.state)) {
        await m.query(
          `update quotation set state='invalidated',version=version+1,updated_at=now() where id=$1`,
          [before.id],
        )
        invalidated = true
      }
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'quote_create','quotation',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.principal,
          id,
          JSON.stringify({
            job: j.id,
            ref,
            revision,
            previous: v.previous ?? null,
            previous_invalidated: invalidated,
            lines: v.lines.length,
            total: priced.total.toString(),
          }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'draft',
        correlation: i.correlation,
        related: [j.id, ...(v.previous ? [v.previous] : [])],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
