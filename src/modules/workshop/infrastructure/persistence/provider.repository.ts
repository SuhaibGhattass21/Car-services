import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  CreateProviderOutcome,
  CreateProviderRefusal,
  ProviderPort,
} from '../../application/ports/provider.port'
import { T } from './diagnosis-reach.repository'

const stop = (outcome: CreateProviderRefusal) =>
  new Stop<CreateProviderOutcome>({ outcome } as CreateProviderOutcome)
const COLS = `v.id,v.version,v.name,v.kind,v.internal,v.phone,v.address,v.lat::float8 lat,v.lon::float8 lon,v.contacts,
 v.capabilities,v.availability,v.rating::float8 rating,v.active,
 ${['created_at', 'updated_at'].map((k) => `${T('v', k)} ${k}`).join(',')}`
/** Optional fields are left out when empty. */
const shape = (r: Record<string, unknown>) => {
  for (const k of Object.keys(r)) if (r[k] === null) delete r[k]
  return r as never
}

export class ProviderRepository implements ProviderPort {
  constructor(private readonly db: DataSource) {}
  async list(p: Parameters<ProviderPort['list']>[0], f: Parameters<ProviderPort['list']>[1]) {
    const rows = await this.db.query(
      `select ${COLS},${T('v', 'updated_at')} mark from provider v
 where ($1::uuid IS NULL OR v.contract=$1)
 AND ($2::timestamptz IS NULL OR v.updated_at>$2)
 AND ($3::timestamptz IS NULL OR (v.updated_at,v.id)>($3,$4::uuid))
 ORDER BY v.updated_at,v.id LIMIT $5`,
      [f.contract ?? null, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
    return rows.map(shape)
  }
  async find(id: string) {
    const row = (await this.db.query(`select ${COLS} from provider v where v.id=$1`, [id]))[0]
    return row ? shape(row) : null
  }
  async commercial(id: string) {
    const row = (
      await this.db.query(`select v.id,v.pricing,v.terms,v.contract from provider v where v.id=$1`, [id])
    )[0]
    return row ? shape(row) : null
  }
  create(i: Parameters<ProviderPort['create']>[0]) {
    const scope = 'post_providers',
      v = i.value
    return stopping<CreateProviderOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (
        v.contract &&
        (
          await m.query(`select 1 from asset where id=$1 AND state='clean' AND owner=$2`, [
            v.contract,
            i.principal,
          ])
        ).length === 0
      )
        throw stop('invalid_contract')
      // Two people adding the same partner at once are serialized on its name.
      await m.query(`select pg_advisory_xact_lock(hashtext($1))`, [
        'provider:' + v.kind + v.name.toLowerCase(),
      ])
      if (
        (
          await m.query(
            `select 1 from provider where kind=$1 AND lower(name)=lower($2) AND phone=$3 limit 1`,
            [v.kind, v.name, v.phone],
          )
        ).length > 0
      )
        throw stop('provider_exists')
      const id = randomUUID()
      await m.query(
        `insert into provider(id,name,kind,internal,phone,address,lat,lon,contacts,capabilities,pricing,terms,contract,availability,active)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11,$12,$13,$14,$15)`,
        [
          id,
          v.name,
          v.kind,
          v.internal,
          v.phone,
          v.address,
          v.lat ?? null,
          v.lon ?? null,
          JSON.stringify(v.contacts),
          JSON.stringify(v.capabilities),
          v.pricing ?? null,
          v.terms ?? null,
          v.contract ?? null,
          v.availability ?? null,
          v.active,
        ],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,'provider_create','provider',$3,$4,null,$5,now())`,
        [
          randomUUID(),
          i.principal,
          id,
          JSON.stringify({ kind: v.kind, internal: v.internal }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: v.active ? 'active' : 'inactive',
        correlation: i.correlation,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
