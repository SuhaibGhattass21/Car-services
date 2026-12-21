import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { AddressOutcome, AddressPort } from '../../application/ports/address.port'
import { MAX_ADDRESSES } from '../../domain/rules/address.rules'

type Refusal = Exclude<AddressOutcome['outcome'], 'done' | 'replay'>
const stop = (outcome: Refusal) => new Stop<AddressOutcome>({ outcome } as AddressOutcome)
const T = (c: string) => `to_char(a.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `a.id,a.version,a.customer,a.label,a.detail,a.contact,a.phone,a.lat::float8 lat,a.lon::float8 lon,a.preferred,${T('created_at')} created_at,${T('updated_at')} updated_at`
// $1 is the caller's principal. A customer sees only their own addresses that are still in use.
const MINE = `a.customer=(select id from customer where actor=$1) AND a.archived_at IS NULL`
const shape = (r: Record<string, unknown>) => {
  for (const k of ['contact', 'phone', 'lat', 'lon']) if (r[k] === null) delete r[k]
  return r as never
}

export class AddressRepository implements AddressPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<AddressPort['list']>[0],
    f: Parameters<AddressPort['list']>[1],
    self: string,
  ) {
    // Asking for someone else's customer id narrows to nothing, never to their data.
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from address a where ${MINE}
 AND ($2::uuid IS NULL OR a.customer=$2)
 AND ($3::timestamptz IS NULL OR a.updated_at>$3)
 AND ($4::timestamptz IS NULL OR (a.updated_at,a.id)>($4,$5::uuid))
 ORDER BY a.updated_at,a.id LIMIT $6`,
      [
        self,
        f.customer ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string) {
    const row = (
      await this.db.query(`select ${COLS} from address a where a.id=$2 AND ${MINE}`, [self, id])
    )[0]
    return row ? shape(row) : null
  }
  create(i: Parameters<AddressPort['create']>[0]) {
    const scope = 'post_addresses',
      v = i.value
    return stopping<AddressOutcome>(this.db, async (m) => {
      // Saved for the caller's own customer record, and no other.
      const me = (await m.query(`select id from customer where actor=$1`, [i.actor]))[0]
      if (!me || me.id !== v.customer) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, i.receipt)
      await m.query(`select pg_advisory_xact_lock(hashtext($1))`, ['address:' + me.id])
      if (
        (
          await m.query(
            `select count(*)::int n from address where customer=$1 AND archived_at IS NULL`,
            [me.id],
          )
        )[0].n >= MAX_ADDRESSES
      )
        throw stop('limit')
      // One preferred place at a time. The new one takes over.
      if (v.preferred)
        await m.query(
          `update address set preferred=false,updated_at=now(),version=version+1 where customer=$1 AND preferred AND archived_at IS NULL`,
          [me.id],
        )
      await m.query(
        `insert into address(id,customer,label,detail,contact,phone,lat,lon,preferred) values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          i.id,
          me.id,
          v.label,
          v.detail,
          v.contact ?? null,
          v.phone ?? null,
          v.lat ?? null,
          v.lon ?? null,
          v.preferred,
        ],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'address_create','address',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.actor,
          i.id,
          JSON.stringify({ label: v.label, preferred: v.preferred }),
          i.correlation,
        ],
      )
      await saveReceipt(m, scope, i.key, i.receipt)
      return { outcome: 'done', receipt: i.receipt }
    })
  }
  archive(i: Parameters<AddressPort['archive']>[0]) {
    const scope = 'post_addresses_id_archive'
    return stopping<AddressOutcome>(this.db, async (m) => {
      const row = (
        await m.query(
          `select a.version,a.label,a.preferred,a.archived_at from address a where a.id=$2 AND a.customer=(select id from customer where actor=$1) for update of a`,
          [i.actor, i.id],
        )
      )[0]
      if (!row) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      // Already archived under another key: it no longer exists for the customer.
      if (row.archived_at) throw stop('not_found')
      if (row.version !== i.version) throw stop('stale')
      // Archived, not deleted: the row stays for the record, and an archived place is never preferred.
      const [upd] = (await m.query(
        `update address set archived_at=now(),preferred=false,updated_at=now(),version=version+1 where id=$1 returning version`,
        [i.id],
      )) as [{ version: number }[], number]
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,correlation,occurred)
 values($1,$2,'address_archive','address',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.actor,
          i.id,
          JSON.stringify({ label: row.label, preferred: row.preferred }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: i.id,
        version: upd[0].version,
        state: 'archived',
        correlation: i.correlation,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
