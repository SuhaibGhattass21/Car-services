import type { DataSource } from 'typeorm'
import type { CustodyReach } from '../../application/ports/custody-read.port'
import type { SignatureReadPort } from '../../application/ports/signature-read.port'
import { HANDOVER_REACH, T } from './handover-reach.repository'

const COLS = `s.id,s.version,s.handover,s.signer,s.party,s.capacity,s.proof,s.digest,
 ${['created_at', 'updated_at', 'signed_at'].map((c) => `${T('s', c)} ${c}`).join(',')}`
const REACH = `exists(select 1 from handover h where h.id=s.handover AND ${HANDOVER_REACH})`
/** Optional fields are left out when empty. */
const shape = (r: Record<string, unknown>) => {
  for (const k of Object.keys(r)) if (r[k] === null) delete r[k]
  return r as never
}
// $1 all, $2 department, $3 assigned, $4 caller's principal, $5 acting as a customer (never, here).
const args = (r: CustodyReach, self: string) => [r.all, r.department, r.assigned, self, false]

export class SignatureReadRepository implements SignatureReadPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<SignatureReadPort['list']>[0],
    f: Parameters<SignatureReadPort['list']>[1],
    self: string,
    r: CustodyReach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('s', 'updated_at')} mark from signature s where ${REACH}
 AND ($6::uuid IS NULL OR s.handover=$6) AND ($7::uuid IS NULL OR s.signer=$7) AND ($8::uuid IS NULL OR s.proof=$8)
 AND ($9::timestamptz IS NULL OR s.updated_at>$9)
 AND ($10::timestamptz IS NULL OR (s.updated_at,s.id)>($10,$11::uuid))
 ORDER BY s.updated_at,s.id LIMIT $12`,
      [
        ...args(r, self),
        f.handover ?? null,
        f.signer ?? null,
        f.proof ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, r: CustodyReach) {
    const row = (
      await this.db.query(`select ${COLS} from signature s where s.id=$6 AND ${REACH}`, [
        ...args(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
}
