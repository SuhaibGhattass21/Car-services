import type { DataSource } from 'typeorm'
import type { WorkshopReach } from '../../application/ports/diagnosis-read.port'
import type { WorkOrderInsightPort } from '../../application/ports/work-order-insight.port'
import { JOB_RULE, reachArgs, T } from './diagnosis-reach.repository'

/** The work order `w`, reached through its job. */
const REACH = `exists(select 1 from job j where j.id=w.job AND ${JOB_RULE})`
const shape = (r: Record<string, unknown>) => {
  for (const k of Object.keys(r)) if (r[k] === null) delete r[k]
  return r as never
}

export class WorkOrderInsightRepository implements WorkOrderInsightPort {
  constructor(private readonly db: DataSource) {}
  async feedback(
    work: string,
    p: Parameters<WorkOrderInsightPort['feedback']>[1],
    f: Parameters<WorkOrderInsightPort['feedback']>[2],
    self: string,
    r: WorkshopReach,
  ) {
    const found = await this.db.query(`select 1 from work_order w where w.id=$5 AND ${REACH}`, [
      ...reachArgs(r, self),
      work,
    ])
    if (found.length === 0) return null
    const rows = await this.db.query(
      `select x.id,x.version,x.work,x.workshop,x.author,x.findings,x.recommendations,
 ${['created_at', 'updated_at', 'recorded'].map((c) => `${T('x', c)} ${c}`).join(',')},${T('x', 'updated_at')} mark
 from internal_feedback x join work_order w on w.id=x.work
 where x.work=$1 AND ($2::uuid IS NULL OR w.job=$2) AND ($3::uuid IS NULL OR w.item=$3)
 AND ($4::uuid IS NULL OR w.workshop=$4) AND ($5::uuid IS NULL OR w.correction_of=$5)
 AND ($6::uuid IS NULL OR w.failed_qc=$6) AND ($7::text IS NULL OR w.state=$7)
 AND ($8::timestamptz IS NULL OR x.updated_at>$8)
 AND ($9::timestamptz IS NULL OR (x.updated_at,x.id)>($9,$10::uuid))
 ORDER BY x.updated_at,x.id LIMIT $11`,
      [
        work,
        f.job ?? null,
        f.item ?? null,
        f.workshop ?? null,
        f.correction_of ?? null,
        f.failed_qc ?? null,
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async specification(
    work: string,
    p: Parameters<WorkOrderInsightPort['specification']>[1],
    self: string,
    r: WorkshopReach,
  ) {
    const w = (
      await this.db.query(`select w.state from work_order w where w.id=$5 AND ${REACH}`, [
        ...reachArgs(r, self),
        work,
      ])
    )[0]
    if (!w) return null
    // Only lines of an accepted quotation are authorized scope, and the fee is the company's own.
    const rows = await this.db.query(
      `select l.id,l.work,l.part,l.description,l.qty::float8 qty,l.unit,l.brand,l.condition,${T('l', 'updated_at')} mark
 from quote_line l join quotation q on q.id=l.quote
 where l.work=$1 AND q.state='accepted' AND l.kind<>'fee'
 AND ($2::timestamptz IS NULL OR l.updated_at>$2)
 AND ($3::timestamptz IS NULL OR (l.updated_at,l.id)>($3,$4::uuid))
 ORDER BY l.updated_at,l.id LIMIT $5`,
      [work, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
    return { state: w.state as string, lines: rows.map(shape) }
  }
}
