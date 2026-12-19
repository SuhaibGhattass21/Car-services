import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../identity/application/roles'
import { claimKey, Stop, stopping } from '../../identity/infrastructure/idempotent'
import type { LookupOutcome, LookupStore } from '../application/lookup-admin'

const stop = (outcome: Exclude<LookupOutcome['outcome'], 'done' | 'replay'>) =>
  new Stop<LookupOutcome>({ outcome } as LookupOutcome)
const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `id,version,family,code,parent,label_en,label_ar,active,${T('created_at')} created_at,${T('updated_at')} updated_at`
const shape = (r: Record<string, unknown>) => {
  if (r.parent === null) delete r.parent
  return r as never
}

export class PostgresLookupAdmin implements LookupStore {
  constructor(private readonly db: DataSource) {}
  async list(p: Parameters<LookupStore['list']>[0], f: Parameters<LookupStore['list']>[1]) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from lookup
 where ($1::uuid IS NULL OR parent=$1)
 AND ($2::timestamptz IS NULL OR updated_at>$2)
 AND ($3::timestamptz IS NULL OR (updated_at,id)>($3,$4::uuid))
 ORDER BY updated_at,id LIMIT $5`,
      [f.parent ?? null, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
    return rows.map(shape)
  }
  async find(id: string) {
    const r = (await this.db.query(`select ${COLS} from lookup where id=$1`, [id]))[0]
    return r ? shape(r) : null
  }
  create(i: Parameters<LookupStore['create']>[0]) {
    return stopping<LookupOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, 'post_lookups', i.key, i.requestHash, i.receipt)
      const v = i.value
      // A model hangs under a make. Any other option may hang under one of its own family.
      const parent = v.parent
        ? (await m.query(`select family from lookup where id=$1`, [v.parent]))[0]
        : null
      if (v.parent && !parent) throw stop('unknown_parent')
      if (v.family === 'model' && parent?.family !== 'make') throw stop('wrong_parent')
      if (v.family !== 'model' && parent && parent.family !== v.family) throw stop('wrong_parent')
      if (v.family === 'model' && !v.parent) throw stop('wrong_parent')
      // The table has no unique key on family and code, so the check is serialized here.
      await m.query(`select pg_advisory_xact_lock(hashtext('post_lookups'))`)
      if ((await m.query(`select 1 from lookup where family=$1 AND code=$2`, [v.family, v.code]))[0])
        throw stop('duplicate')
      await m.query(
        `insert into lookup(id,family,code,parent,label_en,label_ar,active) values($1,$2,$3,$4,$5,$6,$7)`,
        [i.id, v.family, v.code, v.parent ?? null, v.label_en, v.label_ar, v.active],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'lookup_create','lookup',$3,$4,$5,now())`,
        [randomUUID(), i.actor, i.id, JSON.stringify(v), i.correlation],
      )
      return { outcome: 'done', receipt: i.receipt }
    })
  }
}
