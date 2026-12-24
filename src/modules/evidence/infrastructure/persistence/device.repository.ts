import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { DeviceOutcome, DevicePort } from '../../application/ports/device.port'
import { openToken } from '../../domain/rules/device.rules'

const stop = (outcome: string) => new Stop<DeviceOutcome>({ outcome })
const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`

export class DeviceRepository implements DevicePort {
  constructor(private readonly db: DataSource) {}
  list(p: Parameters<DevicePort['list']>[0], principal: string) {
    return this.db.query(
      `select d.id,d.platform,${T('d.created_at')} created_at,${T('d.created_at')} mark from push_device d
 where d.actor=$1 AND d.revoked_at IS NULL
 AND ($2::timestamptz IS NULL OR d.updated_at>$2)
 AND ($3::timestamptz IS NULL OR (d.created_at,d.id)>($3,$4::uuid))
 ORDER BY d.created_at,d.id LIMIT $5`,
      [principal, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
  }
  register(i: Parameters<DevicePort['register']>[0]) {
    const scope = 'post_devices_register'
    return stopping<DeviceOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      // One live destination per session, and one live registration per token for this account.
      const live: { id: string; session: string; token_cipher: string }[] = await m.query(
        `select id,session,token_cipher from push_device where actor=$1 AND revoked_at IS NULL for update`,
        [i.principal],
      )
      const old = live.filter((d) => {
        if (d.session === i.session) return true
        try {
          return openToken(d.token_cipher) === i.token
        } catch {
          return false
        }
      })
      if (old.length)
        await m.query(
          `update push_device set revoked_at=now(),updated_at=now(),version=version+1 where id=any($1)`,
          [old.map((d) => d.id)],
        )
      await m.query(
        `insert into push_device(id,actor,session,platform,token_cipher) values($1,$2,$3,$4,$5)`,
        [i.id, i.principal, i.session, i.platform, i.cipher],
      )
      // The log never holds the token.
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'device_register','push_device',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.principal,
          i.id,
          JSON.stringify({ platform: i.platform, replaced: old.length }),
          i.correlation,
        ],
      )
      const receipt: Receipt = { id: i.id, version: 1, state: 'registered', correlation: i.correlation }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  unregister(i: Parameters<DevicePort['unregister']>[0]) {
    const scope = 'post_devices_id_unregister'
    return stopping<DeviceOutcome>(this.db, async (m) => {
      const d = (
        await m.query(
          `select id,version,revoked_at from push_device where id=$1 AND actor=$2 for update`,
          [i.id, i.principal],
        )
      )[0]
      if (!d) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (d.revoked_at) throw stop('revoked')
      await m.query(
        `update push_device set revoked_at=now(),updated_at=now(),version=version+1 where id=$1`,
        [d.id],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'device_unregister','push_device',$3,null,$4,now())`,
        [randomUUID(), i.principal, d.id, i.correlation],
      )
      const receipt: Receipt = {
        id: d.id,
        version: d.version + 1,
        state: 'revoked',
        correlation: i.correlation,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
