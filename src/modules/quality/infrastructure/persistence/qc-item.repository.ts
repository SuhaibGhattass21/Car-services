import type { DataSource } from 'typeorm'
import type { QcItemPort } from '../../application/ports/qc-item.port'
import type { QcItemRecord } from '../../domain/rules/qc-item.rules'
import { JOB_RULE, reachArgs } from './qc-reach.repository'

const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
/** An item is reached through the job of the work order its report inspects. */
const REACH = `exists(select 1 from qc_report r join work_order w on w.id=r.work join job j on j.id=w.job
 where r.id=i.report AND ${JOB_RULE})`
const COLS = `i.id,i.version,i.report,i.criterion,i.result,i.critical,i.note,i.corrective,
 ${T('i.created_at')} created_at,${T('i.updated_at')} updated_at`
const shape = (x: Record<string, unknown>) => {
  for (const k of Object.keys(x)) if (x[k] === null) delete x[k]
  return x as unknown as QcItemRecord
}

export class QcItemRepository implements QcItemPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<QcItemPort['list']>[0],
    f: Parameters<QcItemPort['list']>[1],
    self: string,
    r: Parameters<QcItemPort['list']>[3],
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('i.updated_at')} mark from qc_item i where ${REACH}
 AND ($5::uuid IS NULL OR i.report=$5) AND ($6::uuid IS NULL OR i.criterion=$6)
 AND ($7::timestamptz IS NULL OR i.updated_at>$7)
 AND ($8::timestamptz IS NULL OR (i.updated_at,i.id)>($8,$9::uuid))
 ORDER BY i.updated_at,i.id LIMIT $10`,
      [
        ...reachArgs(r, self),
        f.report ?? null,
        f.criterion ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map((x: Record<string, unknown>) => ({ ...shape(x), mark: x.mark as string }))
  }
  async find(id: string, self: string, r: Parameters<QcItemPort['find']>[2]) {
    const row = (
      await this.db.query(`select ${COLS} from qc_item i where i.id=$5 AND ${REACH}`, [
        ...reachArgs(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
}
