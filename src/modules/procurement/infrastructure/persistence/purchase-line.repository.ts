import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { PostMovementOutcome, PurchaseLinePort } from '../../application/ports/purchase-line.port'
import type { Balance, PurchaseLine } from '../../domain/rules/purchase-line.rules'
import { PURCHASE_RULE, reachArgs } from './purchase-reach.repository'

const stop = (outcome: string) => new Stop<PostMovementOutcome>({ outcome })
const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const dec4 = (n: bigint) => `${n / 10_000n}.${(n % 10_000n).toString().padStart(4, '0')}`
/** A line is reached through its purchase. */
const FROM = `purchase_line pl join purchase p ON p.id=pl.purchase left join job j ON j.id=p.job`
const COLS = `pl.id,pl.version,pl.purchase,pl.quote_line,pl.description,pl.qty,pl.unit,pl.cost,
 ${T('pl.created_at')} created_at,${T('pl.updated_at')} updated_at`
const shape = (x: Record<string, unknown>): PurchaseLine => {
  for (const k of Object.keys(x)) if (x[k] === null) delete x[k]
  return { ...x, qty: Number(x.qty), cost: Number(x.cost) } as unknown as PurchaseLine
}
/** Ten-thousandths, so sums of quantities are exact. */
const units = (v: unknown) => BigInt(Math.round(Number(v) * 1e4))
type Sums = Record<string, bigint>
const sumsOf = async (m: { query: (s: string, p: unknown[]) => Promise<unknown[]> }, line: string) => {
  const rows = (await m.query(
    `select kind,coalesce(sum(qty),0) n from movement where line=$1 group by kind`,
    [line],
  )) as { kind: string; n: string }[]
  const s: Sums = { receive: 0n, issue: 0n, return: 0n, replacement: 0n, reverse_issue: 0n }
  for (const r of rows) s[r.kind] = units(r.n)
  return s
}
/** Receipts plus replacements plus reversed issues, less issues and returns. */
const available = (s: Sums) => s.receive + s.replacement + s.reverse_issue - s.issue - s.return

export class PurchaseLineRepository implements PurchaseLinePort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<PurchaseLinePort['list']>[0],
    f: Parameters<PurchaseLinePort['list']>[1],
    self: string,
    r: Parameters<PurchaseLinePort['list']>[3],
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('pl.updated_at')} mark from ${FROM} where ${PURCHASE_RULE}
 AND ($5::uuid IS NULL OR pl.purchase=$5) AND ($6::uuid IS NULL OR pl.quote_line=$6)
 AND ($7::timestamptz IS NULL OR pl.updated_at>$7)
 AND ($8::timestamptz IS NULL OR (pl.updated_at,pl.id)>($8,$9::uuid))
 ORDER BY pl.updated_at,pl.id LIMIT $10`,
      [
        ...reachArgs(r, self),
        f.purchase ?? null,
        f.quote_line ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map((x: Record<string, unknown>) => ({ ...shape(x), mark: x.mark as string }))
  }
  async find(id: string, self: string, r: Parameters<PurchaseLinePort['find']>[2]) {
    const row = (
      await this.db.query(`select ${COLS} from ${FROM} where pl.id=$5 AND ${PURCHASE_RULE}`, [
        ...reachArgs(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  async balance(id: string, self: string, r: Parameters<PurchaseLinePort['balance']>[2]) {
    const line = await this.find(id, self, r)
    if (!line) return null
    const s = await sumsOf(this.db, id)
    const num = (n: bigint) => Number(n) / 1e4
    const b: Balance = {
      received: num(s.receive + s.replacement),
      issued: num(s.issue - s.reverse_issue),
      returned: num(s.return),
      available: num(available(s)),
    }
    return b
  }

  post(i: Parameters<PurchaseLinePort['post']>[0]) {
    const scope = 'post_purchase_lines_id_movements',
      v = i.value
    return stopping<PostMovementOutcome>(this.db, async (m: EntityManager) => {
      const staff = (await m.query(`select id from staff where actor=$1`, [i.principal]))[0]?.id as
        string | undefined
      if (!staff) throw stop('not_staff')
      // Quantities change one posting at a time, serialized on the purchase.
      const l = (
        await m.query(
          `select pl.id,pl.qty,pl.quote_line,pl.purchase,p.id pid,p.kind,p.job,p.state,p.version from ${FROM}
 where pl.id=$5 AND ${PURCHASE_RULE} for update of p`,
          [...reachArgs(i.reach, i.principal), i.id],
        )
      )[0]
      if (!l) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (!['ordered', 'partial', 'received'].includes(l.state)) throw stop('purchase_not_active')
      const s = await sumsOf(m, l.id)
      let work: string | null = null
      if (v.kind === 'receive') {
        if (s.receive + v.qty > units(l.qty)) throw stop('exceeds_order')
      } else if (v.kind === 'issue') {
        if (l.kind === 'internal' ? v.work : !v.work) throw stop('invalid_work')
        if (v.work) {
          // A job line goes only to the work order it was approved for.
          const w = (
            await m.query(
              `select w.id,w.state,w.job,ql.work approved from work_order w join quote_line ql ON ql.id=$2 where w.id=$1`,
              [v.work, l.quote_line],
            )
          )[0]
          if (!w || w.job !== l.job || w.approved !== w.id) throw stop('invalid_work')
          if (['completed', 'cancelled'].includes(w.state)) throw stop('work_closed')
          work = w.id
        }
        if (available(s) < v.qty) throw stop('insufficient')
      } else if (v.kind === 'return') {
        if (available(s) < v.qty) throw stop('insufficient')
      } else {
        // A replacement answers a return, a reversal answers an issue, and neither may exceed what is left of it.
        const answers = v.kind === 'replacement' ? 'return' : 'issue'
        const o = (
          await m.query(`select id,qty,work from movement where id=$1 AND line=$2 AND kind=$3`, [
            v.original,
            l.id,
            answers,
          ])
        )[0]
        if (!o) throw stop('invalid_original')
        const done = (
          await m.query(`select coalesce(sum(qty),0) n from movement where original=$1`, [o.id])
        )[0].n
        if (units(done) + v.qty > units(o.qty)) throw stop('exceeds_original')
        if (v.kind === 'reverse_issue') work = o.work
      }
      const id = randomUUID()
      await m.query(
        `insert into movement(id,line,work,kind,qty,source,destination,receiver,occurred,reason,original)
 values($1,$2,$3,$4,$5,$6,$7,$8,now(),$9,$10)`,
        [
          id,
          l.id,
          work,
          v.kind,
          dec4(v.qty),
          v.source,
          v.destination,
          staff,
          v.reason ?? null,
          v.original ?? null,
        ],
      )
      // Receipts move the purchase from ordered towards received.
      let state = l.state
      if (v.kind === 'receive') {
        const open = await m.query(
          `select 1 from purchase_line pl where pl.purchase=$1 AND
 coalesce((select sum(qty) from movement where line=pl.id AND kind='receive'),0)<pl.qty`,
          [l.pid],
        )
        state = open.length ? 'partial' : 'received'
        if (state !== l.state)
          await m.query(`update purchase set state=$2,version=version+1,updated_at=now() where id=$1`, [
            l.pid,
            state,
          ])
      }
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'purchase_line_movement','movement',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.principal,
          id,
          JSON.stringify({ line: l.id, kind: v.kind, qty: dec4(v.qty), evidence: v.evidence }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: v.kind,
        correlation: i.correlation,
        related: [l.id, l.pid],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
