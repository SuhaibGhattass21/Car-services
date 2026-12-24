import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { WarrantyDone, WarrantyPort } from '../../application/ports/warranty.port'
import type { Warranty } from '../../domain/rules/warranty.rules'
import { JOB_RULE, reachArgs } from './qc-reach.repository'

const stop = (outcome: string) => new Stop<WarrantyDone>({ outcome })
const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `w.id,w.version,w.line,w.provider,w.terms,w.start_event,w.exclusions,w.evidence,
 ${T('w.starts')} starts,${T('w.ends')} ends,${T('w.created_at')} created_at,${T('w.updated_at')} updated_at`
/** A warranty is reached through the job of the quotation its covered line belongs to. */
const REACH = `exists(select 1 from quote_line l join quotation q on q.id=l.quote join job j on j.id=q.job
 where l.id=w.line AND ${JOB_RULE})`
const shape = (x: Record<string, unknown>) => {
  for (const k of Object.keys(x)) if (x[k] === null) delete x[k]
  return x as unknown as Warranty
}

export class WarrantyRepository implements WarrantyPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<WarrantyPort['list']>[0],
    f: Parameters<WarrantyPort['list']>[1],
    self: string,
    r: Parameters<WarrantyPort['list']>[3],
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('w.updated_at')} mark from warranty w where ${REACH}
 AND ($5::uuid IS NULL OR w.line=$5) AND ($6::uuid IS NULL OR w.provider=$6) AND ($7::uuid IS NULL OR w.evidence=$7)
 AND ($8::timestamptz IS NULL OR w.updated_at>$8)
 AND ($9::timestamptz IS NULL OR (w.updated_at,w.id)>($9,$10::uuid))
 ORDER BY w.updated_at,w.id LIMIT $11`,
      [
        ...reachArgs(r, self),
        f.line ?? null,
        f.provider ?? null,
        f.evidence ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map((x: Record<string, unknown>) => ({ ...shape(x), mark: x.mark as string }))
  }
  async find(id: string, self: string, r: Parameters<WarrantyPort['find']>[2]) {
    const row = (
      await this.db.query(`select ${COLS} from warranty w where w.id=$5 AND ${REACH}`, [
        ...reachArgs(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  create(i: Parameters<WarrantyPort['create']>[0]) {
    const scope = 'post_warranties',
      v = i.value
    return stopping<WarrantyDone>(this.db, async (m) => {
      const line = (
        await m.query(
          `select l.id,q.state from quote_line l join quotation q on q.id=l.quote join job j on j.id=q.job
 where l.id=$5 AND ${JOB_RULE}`,
          [...reachArgs(i.reach, i.principal), v.line],
        )
      )[0]
      if (!line) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (line.state !== 'accepted') throw stop('line_not_accepted')
      if (!(await m.query('select 1 from provider where id=$1 AND active', [v.provider])).length)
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
        (
          await m.query('select 1 from warranty where line=$1 AND provider=$2 AND terms=$3', [
            v.line,
            v.provider,
            v.terms,
          ])
        ).length
      )
        throw stop('duplicate')
      await m.query(
        `insert into warranty(id,line,provider,terms,starts,ends,start_event,exclusions,evidence)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          i.id,
          v.line,
          v.provider,
          v.terms,
          v.starts ?? null,
          v.ends ?? null,
          v.start_event,
          v.exclusions ?? null,
          v.evidence ?? null,
        ],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'warranty_create','warranty',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.principal,
          i.id,
          JSON.stringify({ line: v.line, provider: v.provider, proof: !!v.evidence }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: i.id,
        version: 1,
        state: 'recorded',
        correlation: i.correlation,
        related: [v.line],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
