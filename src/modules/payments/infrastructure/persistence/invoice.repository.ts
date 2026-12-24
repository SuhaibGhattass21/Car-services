import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { InvoicePort } from '../../application/ports/invoice.port'
import type { AdjustmentDone } from '../../application/ports/adjustment.port'
import {
  invoiceTotalOf,
  type Invoice,
  type InvoiceReceipt,
  type InvoiceSummary,
} from '../../domain/rules/invoice.rules'
import { JOB_RULE, reachArgs } from './adjustment-reach.repository'

const stop = (outcome: string) => new Stop<AdjustmentDone>({ outcome })
const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `i.id,i.version,i.ref,i.revision,i.job,i.previous,${T('i.issued')} issued,i.currency,i.discount::float8 discount,
 i.taxes::float8 taxes,i.total::float8 total,i.state,${T('i.created_at')} created_at,${T('i.updated_at')} updated_at`
/** $1 all, $2 department, $3 assigned, $4 caller; `i` is the invoice. */
const STAFF = `exists(select 1 from job j where j.id=i.job AND ${JOB_RULE})`
const OWN = `(i.state<>'draft' AND exists(select 1 from job j where j.id=i.job AND j.owner=(select c.id from customer c join principal x on x.id=c.actor where x.id=$4 AND x.state='active') AND $1::boolean IS NOT NULL AND $2::boolean IS NOT NULL AND $3::boolean IS NOT NULL))`
const reachOf = (r: { customer?: boolean }) => (r.customer ? OWN : STAFF)
const shape = <T>(x: Record<string, unknown>) => {
  for (const k of Object.keys(x)) if (x[k] === null) delete x[k]
  return x as unknown as T
}
/**
 * What verified money counts toward an invoice: allocations to its lines, and to the fee components its
 * lines come from, each counted once. Reversed allocations are left out.
 */
const APPLIED = `select a.payment,a.amount from allocation a join payment p on p.id=a.payment
 where p.state='verified' AND a.reversed_by IS NULL
 AND (a.invoice_line in (select id from invoice_line where invoice=$1)
  OR a.component in (select component from invoice_line where invoice=$1 AND component IS NOT NULL))`
const paidOf = async (m: { query: DataSource['query'] }, invoice: string) =>
  Number((await m.query(`select coalesce(sum(x.amount),0)::text n from (${APPLIED}) x`, [invoice]))[0].n)

export class InvoiceRepository implements InvoicePort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<InvoicePort['list']>[0],
    f: Parameters<InvoicePort['list']>[1],
    self: string,
    r: Parameters<InvoicePort['list']>[3],
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('i.updated_at')} mark from invoice i where ${reachOf(r)}
 AND ($5::uuid IS NULL OR i.job=$5) AND ($6::uuid IS NULL OR i.previous=$6) AND ($7::text IS NULL OR i.state=$7)
 AND ($8::timestamptz IS NULL OR i.updated_at>$8)
 AND ($9::timestamptz IS NULL OR (i.updated_at,i.id)>($9,$10::uuid))
 ORDER BY i.updated_at,i.id LIMIT $11`,
      [
        ...reachArgs(r, self),
        f.job ?? null,
        f.previous ?? null,
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map((x: Record<string, unknown>) => ({ ...shape<Invoice>(x), mark: x.mark as string }))
  }
  async find(id: string, self: string, r: Parameters<InvoicePort['find']>[2]) {
    const row = (
      await this.db.query(`select ${COLS} from invoice i where i.id=$5 AND ${reachOf(r)}`, [
        ...reachArgs(r, self),
        id,
      ])
    )[0]
    return row ? shape<Invoice>(row) : null
  }
  async summary(id: string, self: string, r: Parameters<InvoicePort['summary']>[2]) {
    const inv = await this.find(id, self, r)
    if (!inv) return null
    const lines = await this.db.query(
      `select id,description,qty::float8 qty,price::float8 price,discount::float8 discount,total::float8 total
 from invoice_line where invoice=$1 order by created_at,id`,
      [id],
    )
    const paid = await paidOf(this.db, id)
    const { version: _v, created_at: _c, updated_at: _u, previous: _p, ...rest } = inv
    return { ...rest, paid, outstanding: Math.max(inv.total - paid, 0), lines } as InvoiceSummary
  }
  async receipt(id: string, self: string, r: Parameters<InvoicePort['receipt']>[2]) {
    const inv = await this.find(id, self, r)
    if (!inv) return null
    const payments = await this.db.query(
      `select x.payment,p.method,sum(x.amount)::float8 amount,${T('p.verified')} verified
 from (${APPLIED}) x join payment p on p.id=x.payment group by x.payment,p.method,p.verified order by p.verified,x.payment`,
      [id],
    )
    return {
      id: inv.id,
      ref: inv.ref,
      revision: inv.revision,
      total: inv.total,
      currency: inv.currency,
      payments,
    } as InvoiceReceipt
  }
  issue(i: Parameters<InvoicePort['issue']>[0]) {
    const scope = 'post_invoices_id_issue'
    return stopping<AdjustmentDone>(this.db, async (m: EntityManager) => {
      const inv = (
        await m.query(
          `select i.id,i.version,i.state,i.job,i.previous,i.discount::text discount,i.taxes::text taxes,i.total::text total
 from invoice i where i.id=$5 AND ${STAFF} for update of i`,
          [...reachArgs(i.reach, i.principal), i.id],
        )
      )[0]
      if (!inv) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (inv.version !== i.version) throw stop('stale')
      if (inv.state !== 'draft') throw stop('not_draft')
      const sum = await m.query(
        `select count(*)::int n,coalesce(sum(total),0)::text s from invoice_line where invoice=$1`,
        [inv.id],
      )
      if (sum[0].n === 0) throw stop('no_lines')
      if (
        invoiceTotalOf(Number(sum[0].s), Number(inv.discount), Number(inv.taxes)) !== Number(inv.total)
      )
        throw stop('total_mismatch')
      // One bill per job: a revision replaces the issued invoice it names.
      const active = await m.query(
        `select id,state from invoice where job=$1 AND state in ('issued','settled') AND id<>$2 for update`,
        [inv.job, inv.id],
      )
      if (inv.previous) {
        const prev = (
          await m.query('select id,job,state from invoice where id=$1 for update', [inv.previous])
        )[0]
        if (!prev || prev.job !== inv.job || prev.state !== 'issued') throw stop('previous_invalid')
        if (active.some((x: { id: string }) => x.id !== prev.id)) throw stop('issued_exists')
        await m.query(
          `update invoice set state='superseded',version=version+1,updated_at=now() where id=$1`,
          [prev.id],
        )
      } else if (active.length) throw stop('issued_exists')
      // Verified money already allocated to its lines is deducted once, here.
      const paid = await paidOf(m, inv.id)
      const state = paid >= Number(inv.total) ? 'settled' : 'issued'
      await m.query(
        `update invoice set state=$2,issued=now(),version=version+1,updated_at=now() where id=$1`,
        [inv.id, state],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,correlation,occurred)
 values($1,$2,'invoice_issue','invoice',$3,$4,$5,$6,now())`,
        [
          randomUUID(),
          i.principal,
          inv.id,
          JSON.stringify({ state: 'draft' }),
          JSON.stringify({ state, paid, total: Number(inv.total), replaces: inv.previous ?? null }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: inv.id,
        version: inv.version + 1,
        state,
        correlation: i.correlation,
        related: [inv.job, ...(inv.previous ? [inv.previous] : [])],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  build(i: Parameters<InvoicePort['build']>[0]) {
    const scope = 'post_jobs_id_invoices',
      v = i.value
    return stopping<AdjustmentDone>(this.db, async (m: EntityManager) => {
      const job = (
        await m.query(
          `select j.id,j.request,j.state from job j where j.id=$5 AND ${JOB_RULE} for update of j`,
          [...reachArgs(i.reach, i.principal), i.job],
        )
      )[0]
      if (!job) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (['closed', 'terminated'].includes(job.state)) throw stop('job_closed')
      // Only charges the customer accepted can be billed: an accepted quotation and an accepted fee offer.
      const quoted = await m.query(
        `select l.id,l.description,l.qty::text qty,l.selling::text price,l.discount::text discount,l.total::text total
 from quote_line l join quotation q on q.id=l.quote where l.id=any($1::uuid[]) AND q.job=$2 AND q.state='accepted'`,
        [v.source_lines, job.id],
      )
      const fees = await m.query(
        `select c.id,c.description,c.amount::text amount from fee_component c join fee_offer o on o.id=c.offer
 where c.id=any($1::uuid[]) AND o.request=$2 AND o.state='accepted'`,
        [v.fee_components, job.request],
      )
      if (quoted.length !== v.source_lines.length || fees.length !== v.fee_components.length)
        throw stop('invalid_source')
      let revision = 1,
        ref = 'INV-' + randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()
      const active = await m.query(
        `select id from invoice where job=$1 AND state in ('issued','settled') for update`,
        [job.id],
      )
      if (v.previous) {
        const prev = (
          await m.query('select id,job,ref,revision,state from invoice where id=$1 for update', [
            v.previous,
          ])
        )[0]
        if (!prev || prev.job !== job.id || prev.state !== 'issued') throw stop('previous_invalid')
        const next = await m.query(
          `select 1 from invoice where previous=$1 AND state in ('draft','issued','settled') limit 1`,
          [prev.id],
        )
        if (next.length) throw stop('previous_replaced')
        if (active.some((x: { id: string }) => x.id !== prev.id)) throw stop('issued_exists')
        ref = prev.ref
        revision = prev.revision + 1
      } else if (active.length) throw stop('issued_exists')
      // A charge sits on one live invoice of the job; the invoice being replaced gives its charges up.
      const billed = await m.query(
        `select 1 from invoice_line l join invoice n on n.id=l.invoice
 where n.job=$1 AND n.state in ('draft','issued','settled') AND n.id is distinct from $2
 AND (l.quote_line=any($3::uuid[]) OR l.component=any($4::uuid[])) limit 1`,
        [job.id, v.previous ?? null, v.source_lines, v.fee_components],
      )
      if (billed.length) throw stop('already_billed')
      const id = randomUUID()
      const lines = [
        ...quoted.map((x: Record<string, string>) => ({ ...x, quote_line: x.id, component: null })),
        ...fees.map((x: Record<string, string>) => ({
          id: x.id,
          description: x.description,
          qty: '1',
          price: x.amount,
          discount: '0',
          total: x.amount,
          quote_line: null,
          component: x.id,
        })),
      ]
      const total = lines.reduce((a, l) => a + BigInt(l.total), 0n)
      await m.query(
        `insert into invoice(id,ref,revision,job,previous,currency,discount,taxes,total,state)
 values($1,$2,$3,$4,$5,'EGP',0,0,$6,'draft')`,
        [id, ref, revision, job.id, v.previous ?? null, total.toString()],
      )
      for (const l of lines)
        await m.query(
          `insert into invoice_line(id,invoice,quote_line,component,description,qty,price,discount,total)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [
            randomUUID(),
            id,
            l.quote_line,
            l.component,
            l.description,
            l.qty,
            l.price,
            l.discount,
            l.total,
          ],
        )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,correlation,occurred)
 values($1,$2,'invoice_build','invoice',$3,$4,$5,$6,now())`,
        [
          randomUUID(),
          i.principal,
          id,
          JSON.stringify({ replaces: v.previous ?? null }),
          JSON.stringify({
            job: job.id,
            ref,
            revision,
            lines: lines.length,
            total: total.toString(),
            reason: v.reason ?? null,
          }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'draft',
        correlation: i.correlation,
        related: [job.id, ...(v.previous ? [v.previous] : [])],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
