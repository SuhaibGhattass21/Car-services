import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, Stop, stopping } from '../../../../shared/idempotency'
import type { BundleItemOutcome, BundleItemPort } from '../../application/ports/bundle-item.port'
import { BUNDLE_FAMILY } from '../../domain/rules/bundle-item.rules'

const stop = (outcome: Exclude<BundleItemOutcome['outcome'], 'done' | 'replay'>) =>
  new Stop<BundleItemOutcome>({ outcome } as BundleItemOutcome)
const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `id,version,bundle,service,${T('created_at')} created_at,${T('updated_at')} updated_at`

export class BundleItemRepository implements BundleItemPort {
  constructor(private readonly db: DataSource) {}
  list(p: Parameters<BundleItemPort['list']>[0], f: Parameters<BundleItemPort['list']>[1]) {
    return this.db.query(
      `select ${COLS},${T('updated_at')} mark from bundle_item
 where ($1::uuid IS NULL OR bundle=$1) AND ($2::uuid IS NULL OR service=$2)
 AND ($3::timestamptz IS NULL OR updated_at>$3)
 AND ($4::timestamptz IS NULL OR (updated_at,id)>($4,$5::uuid))
 ORDER BY updated_at,id LIMIT $6`,
      [
        f.bundle ?? null,
        f.service ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
  }
  async find(id: string) {
    return (await this.db.query(`select ${COLS} from bundle_item where id=$1`, [id]))[0] ?? null
  }
  create(i: Parameters<BundleItemPort['create']>[0]) {
    return stopping<BundleItemOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, 'post_bundle_items', i.key, i.requestHash, i.receipt)
      const v = i.value
      if (
        !(
          await m.query(`select 1 from lookup where id=$1 AND family=$2 AND active`, [
            v.bundle,
            BUNDLE_FAMILY,
          ])
        )[0]
      )
        throw stop('unknown_bundle')
      if (!(await m.query(`select 1 from service where id=$1 AND active`, [v.service]))[0])
        throw stop('unknown_service')
      // The table has no unique key on the pair, so the check is serialized here.
      await m.query(`select pg_advisory_xact_lock(hashtext('post_bundle_items'))`)
      if (
        (
          await m.query(`select 1 from bundle_item where bundle=$1 AND service=$2`, [
            v.bundle,
            v.service,
          ])
        )[0]
      )
        throw stop('duplicate')
      await m.query(`insert into bundle_item(id,bundle,service) values($1,$2,$3)`, [
        i.id,
        v.bundle,
        v.service,
      ])
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'bundle_item_create','bundle_item',$3,$4,$5,now())`,
        [randomUUID(), i.actor, i.id, JSON.stringify(v), i.correlation],
      )
      return { outcome: 'done', receipt: i.receipt }
    })
  }
}
