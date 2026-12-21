import type { DataSource } from 'typeorm'
import type { HandoverReadPort, HandoverWho } from '../../application/ports/handover-read.port'
import { HANDOVER_REACH, JOB_REACH, reachArgs, T } from './handover-reach.repository'

const COLS = `h.id,h.version,h.custody,h.job,h.kind,h.from_party,h.to_party,h.location,h.lat::float8 lat,h.lon::float8 lon,
 h.mileage,h.fuel_pct,h.exterior,h.interior,h.damage,h.belongings,h.keys,h.note,h.verifier,h.digest,h.exception,h.state,
 ${['created_at', 'updated_at', 'captured', 'pin_at', 'verified_at'].map((c) => `${T('h', c)} ${c}`).join(',')}`
/** Optional fields are left out when empty. */
const shape = (r: Record<string, unknown>) => {
  for (const k of Object.keys(r)) if (r[k] === null) delete r[k]
  return r as never
}

export class HandoverReadRepository implements HandoverReadPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<HandoverReadPort['list']>[0],
    f: Parameters<HandoverReadPort['list']>[1],
    self: string,
    w: HandoverWho,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('h', 'updated_at')} mark from handover h where ${HANDOVER_REACH}
 AND ($6::uuid IS NULL OR h.custody=$6) AND ($7::uuid IS NULL OR h.job=$7)
 AND ($8::uuid IS NULL OR h.verifier=$8) AND ($9::uuid IS NULL OR h.exception=$9)
 AND ($10::text IS NULL OR h.state=$10)
 AND ($11::timestamptz IS NULL OR h.updated_at>$11)
 AND ($12::timestamptz IS NULL OR (h.updated_at,h.id)>($12,$13::uuid))
 ORDER BY h.updated_at,h.id LIMIT $14`,
      [
        ...reachArgs(w, self),
        f.custody ?? null,
        f.job ?? null,
        f.verifier ?? null,
        f.exception ?? null,
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async forJob(job: string, p: Parameters<HandoverReadPort['forJob']>[1], self: string, w: HandoverWho) {
    const args = reachArgs(w, self)
    const seen = await this.db.query(`select 1 from job j where j.id=$6 AND ${JOB_REACH}`, [
      ...args,
      job,
    ])
    if (!seen.length) return null
    // A customer sees a packet only once it is sealed; a draft is the crew's working copy.
    const rows = await this.db.query(
      `select h.id,h.kind,h.state,${T('h', 'captured')} captured,${T('h', 'updated_at')} mark from handover h
 where h.job=$1 AND (NOT $2::boolean OR h.state<>'draft')
 AND ($3::timestamptz IS NULL OR h.updated_at>$3)
 AND ($4::timestamptz IS NULL OR (h.updated_at,h.id)>($4,$5::uuid))
 ORDER BY h.updated_at,h.id LIMIT $6`,
      [job, w.customer, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, w: HandoverWho) {
    const row = (
      await this.db.query(`select ${COLS} from handover h where h.id=$6 AND ${HANDOVER_REACH}`, [
        ...reachArgs(w, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  async packet(id: string, self: string, w: HandoverWho) {
    const row = (
      await this.db.query(
        `select h.id,h.state,h.kind,h.location,${T('h', 'captured')} captured,${T('h', 'pin_at')} pin_at,h.digest
 from handover h where h.id=$6 AND ${HANDOVER_REACH}`,
        [...reachArgs(w, self), id],
      )
    )[0]
    if (!row) return null
    return row.digest === null
      ? { sealed: false as const }
      : { sealed: true as const, value: shape(row) }
  }
  async summary(id: string, self: string, w: HandoverWho) {
    const row = (
      await this.db.query(
        `select h.id,h.kind,h.location,${T('h', 'captured')} captured,h.mileage,h.fuel_pct,h.exterior,h.interior,
 h.damage,h.belongings,h.keys,h.state,h.digest from handover h where h.id=$6 AND ${HANDOVER_REACH}`,
        [...reachArgs(w, self), id],
      )
    )[0]
    if (!row) return null
    if (row.digest === null) return { sealed: false as const }
    // Only files that passed the scan, and for a customer only those the sealed packet shares with its parties.
    const evidence = await this.db.query(
      `select a.asset from attachment a join asset s on s.id=a.asset
 where a.target_type='handover' AND a.target=$1 AND s.state='clean' AND a.visibility<>'private'
 AND (NOT $2::boolean OR a.visibility in ('related','customer')) order by a.created_at,a.id`,
      [id, w.customer],
    )
    return {
      sealed: true as const,
      value: shape({ ...row, evidence: evidence.map((e: { asset: string }) => e.asset) }),
    }
  }
}
