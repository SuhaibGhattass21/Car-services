import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  CreateResourceOutcome,
  CreateResourceRefusal,
  ResourcePort,
} from '../../application/ports/resource.port'
import { T } from './diagnosis-reach.repository'

const stop = (outcome: CreateResourceRefusal) =>
  new Stop<CreateResourceOutcome>({ outcome } as CreateResourceOutcome)
const COLS = `v.id,v.version,v.workshop,v.kind,v.staff,v.label,v.specialty,v.available,
 ${['created_at', 'updated_at'].map((c) => `${T('v', c)} ${c}`).join(',')}`
/** Optional fields are left out when empty. */
const shape = (r: Record<string, unknown>) => {
  for (const k of Object.keys(r)) if (r[k] === null) delete r[k]
  return r as never
}

export class ResourceRepository implements ResourcePort {
  constructor(private readonly db: DataSource) {}
  async list(p: Parameters<ResourcePort['list']>[0], f: Parameters<ResourcePort['list']>[1]) {
    const rows = await this.db.query(
      `select ${COLS},${T('v', 'updated_at')} mark from resource v
 where ($1::uuid IS NULL OR v.workshop=$1) AND ($2::uuid IS NULL OR v.staff=$2)
 AND ($3::timestamptz IS NULL OR v.updated_at>$3)
 AND ($4::timestamptz IS NULL OR (v.updated_at,v.id)>($4,$5::uuid))
 ORDER BY v.updated_at,v.id LIMIT $6`,
      [
        f.workshop ?? null,
        f.staff ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string) {
    const row = (await this.db.query(`select ${COLS} from resource v where v.id=$1`, [id]))[0]
    return row ? shape(row) : null
  }
  create(i: Parameters<ResourcePort['create']>[0]) {
    const scope = 'post_resources',
      v = i.value
    return stopping<CreateResourceOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      // Locking the workshop serializes additions to it, so the duplicate check holds.
      const w = await m.query(
        `select 1 from provider where id=$1 AND kind='workshop' AND active for update`,
        [v.workshop],
      )
      if (w.length === 0) throw stop('invalid_workshop')
      if (
        v.staff &&
        (await m.query(`select 1 from staff where id=$1 AND active`, [v.staff])).length === 0
      )
        throw stop('invalid_staff')
      const dup = await m.query(
        `select 1 from resource where workshop=$1 AND kind=$2 AND lower(label)=lower($3) limit 1`,
        [v.workshop, v.kind, v.label],
      )
      if (dup.length > 0) throw stop('duplicate')
      const id = randomUUID()
      await m.query(
        `insert into resource(id,workshop,kind,staff,label,specialty,available) values($1,$2,$3,$4,$5,$6,$7)`,
        [id, v.workshop, v.kind, v.staff ?? null, v.label, v.specialty, v.available],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,'resource_create','resource',$3,$4,null,$5,now())`,
        [
          randomUUID(),
          i.principal,
          id,
          JSON.stringify({ workshop: v.workshop, kind: v.kind }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: v.available ? 'available' : 'unavailable',
        correlation: i.correlation,
        related: [v.workshop],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
