import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  CompatibilityPort,
  CreateCompatibilityOutcome,
  CreateCompatibilityRefusal,
} from '../../application/ports/compatibility.port'
import { T } from './diagnosis-reach.repository'

const stop = (outcome: CreateCompatibilityRefusal) =>
  new Stop<CreateCompatibilityOutcome>({ outcome } as CreateCompatibilityOutcome)
const COLS = `c.id,c.version,c.provider,c.make,c.model,c.category,c.specification,
 ${['created_at', 'updated_at'].map((k) => `${T('c', k)} ${k}`).join(',')}`
/** Optional fields are left out when empty. */
const shape = (r: Record<string, unknown>) => {
  for (const k of Object.keys(r)) if (r[k] === null) delete r[k]
  return r as never
}

export class CompatibilityRepository implements CompatibilityPort {
  constructor(private readonly db: DataSource) {}
  async list(p: Parameters<CompatibilityPort['list']>[0], f: Parameters<CompatibilityPort['list']>[1]) {
    const rows = await this.db.query(
      `select ${COLS},${T('c', 'updated_at')} mark from compatibility c
 where ($1::uuid IS NULL OR c.provider=$1) AND ($2::uuid IS NULL OR c.make=$2)
 AND ($3::uuid IS NULL OR c.model=$3) AND ($4::uuid IS NULL OR c.category=$4)
 AND ($5::timestamptz IS NULL OR c.updated_at>$5)
 AND ($6::timestamptz IS NULL OR (c.updated_at,c.id)>($6,$7::uuid))
 ORDER BY c.updated_at,c.id LIMIT $8`,
      [
        f.provider ?? null,
        f.make ?? null,
        f.model ?? null,
        f.category ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string) {
    const row = (await this.db.query(`select ${COLS} from compatibility c where c.id=$1`, [id]))[0]
    return row ? shape(row) : null
  }
  create(i: Parameters<CompatibilityPort['create']>[0]) {
    const scope = 'post_compatibilities',
      v = i.value
    return stopping<CreateCompatibilityOutcome>(this.db, async (m) => {
      // The provider is locked so the same entry cannot be recorded twice at once.
      const p = (
        await m.query(`select id from provider where id=$1 AND kind='supplier' AND active for update`, [
          v.provider,
        ])
      )[0]
      if (!p) throw stop('invalid_provider')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      const lookup = async (id: string | undefined, family: string, parent?: string) =>
        id === undefined ||
        (
          await m.query(
            `select 1 from lookup where id=$1 AND family=$2 AND active AND ($3::uuid IS NULL OR parent=$3)`,
            [id, family, parent ?? null],
          )
        ).length > 0
      if (
        !(await lookup(v.make, 'make')) ||
        !(await lookup(v.model, 'model', v.make)) ||
        !(await lookup(v.category, 'category'))
      )
        throw stop('invalid_lookup')
      if (
        (
          await m.query(
            `select 1 from compatibility where provider=$1 AND make=$2 AND model IS NOT DISTINCT FROM $3
 AND category IS NOT DISTINCT FROM $4 AND specification IS NOT DISTINCT FROM $5 limit 1`,
            [v.provider, v.make, v.model ?? null, v.category ?? null, v.specification ?? null],
          )
        ).length > 0
      )
        throw stop('duplicate')
      const id = randomUUID()
      await m.query(
        `insert into compatibility(id,provider,make,model,category,specification) values($1,$2,$3,$4,$5,$6)`,
        [id, v.provider, v.make, v.model ?? null, v.category ?? null, v.specification ?? null],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,'compatibility_create','compatibility',$3,$4,null,$5,now())`,
        [
          randomUUID(),
          i.principal,
          id,
          JSON.stringify({ provider: v.provider, make: v.make }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'recorded',
        correlation: i.correlation,
        related: [v.provider],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
