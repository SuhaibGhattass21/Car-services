import type { DataSource } from 'typeorm'
import type { DiagnosisReadPort, WorkshopReach } from '../../application/ports/diagnosis-read.port'
import { DIAGNOSIS_REACH, reachArgs, T } from './diagnosis-reach.repository'

const COLS = `d.id,d.version,d.work,d.workshop,d.author,d.form,d.symptoms,d.findings,d.components,d.proposed,d.severity,d.notes,d.state,
 ${['created_at', 'updated_at', 'eta'].map((c) => `${T('d', c)} ${c}`).join(',')}`
/** Optional fields are left out when empty. */
const shape = (r: Record<string, unknown>) => {
  for (const k of Object.keys(r)) if (r[k] === null) delete r[k]
  return r as never
}

export class DiagnosisReadRepository implements DiagnosisReadPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<DiagnosisReadPort['list']>[0],
    f: Parameters<DiagnosisReadPort['list']>[1],
    self: string,
    r: WorkshopReach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('d', 'updated_at')} mark from diagnosis d where ${DIAGNOSIS_REACH}
 AND ($5::uuid IS NULL OR d.work=$5) AND ($6::uuid IS NULL OR d.workshop=$6)
 AND ($7::uuid IS NULL OR d.author=$7) AND ($8::uuid IS NULL OR d.form=$8)
 AND ($9::text IS NULL OR d.state=$9)
 AND ($10::timestamptz IS NULL OR d.updated_at>$10)
 AND ($11::timestamptz IS NULL OR (d.updated_at,d.id)>($11,$12::uuid))
 ORDER BY d.updated_at,d.id LIMIT $13`,
      [
        ...reachArgs(r, self),
        f.work ?? null,
        f.workshop ?? null,
        f.author ?? null,
        f.form ?? null,
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, r: WorkshopReach) {
    const row = (
      await this.db.query(`select ${COLS} from diagnosis d where d.id=$5 AND ${DIAGNOSIS_REACH}`, [
        ...reachArgs(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  async cost(id: string, self: string, r: WorkshopReach) {
    const row = (
      await this.db.query(`select d.id,d.labor from diagnosis d where d.id=$5 AND ${DIAGNOSIS_REACH}`, [
        ...reachArgs(r, self),
        id,
      ])
    )[0]
    return row ? { id: row.id, labor: Number(row.labor) } : null
  }
  async review(id: string, self: string, r: WorkshopReach) {
    const row = (
      await this.db.query(
        `select d.id,d.work,d.findings,d.components,d.proposed,d.severity,d.state from diagnosis d
 where d.id=$5 AND ${DIAGNOSIS_REACH}`,
        [...reachArgs(r, self), id],
      )
    )[0]
    return row ?? null
  }
}
