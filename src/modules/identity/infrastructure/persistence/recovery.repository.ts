import { createHash, randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Redis } from 'ioredis'
import type { RecoveryPort } from '../../application/ports/recover.port'

const LIMIT = 5,
  WINDOW_SECONDS = 900 // Proposed throttle. Not an approved policy.
class Replay extends Error {}

export class RecoveryRepository implements RecoveryPort {
  constructor(
    private readonly db: DataSource,
    private readonly redis: Redis,
  ) {}
  async allowed(login: string) {
    const k = 'recover:' + createHash('sha256').update(login).digest('hex').slice(0, 32)
    const n = await this.redis.incr(k)
    if (n === 1) await this.redis.expire(k, WINDOW_SECONDS)
    return n <= LIMIT
  }
  async request(i: Parameters<RecoveryPort['request']>[0]) {
    try {
      return await this.db.transaction(async (m) => {
        // The saved outcome is the generic receipt, so a replay answers the same whether or not the account exists.
        const claimed = await m.query(
          `insert into dedup(id,scope,key,request_hash,result,expires)
 values($1,'post_auth_recover',$2,$3,$4::jsonb,now()+interval '24 hours')
 on conflict (scope,key) do nothing returning id`,
          [randomUUID(), i.key, i.requestHash, JSON.stringify(i.receipt)],
        )
        if (claimed.length === 0) throw new Replay()
        const found = await m.query(
          `select p.id,s.phone from principal p join staff s ON s.actor=p.id
 where p.kind='staff' AND p.state='active' AND p.password_hash IS NOT NULL AND s.active
  AND s.start_date <= (now() at time zone 'Africa/Cairo')::date
  AND (s.end_date IS NULL OR s.end_date >= (now() at time zone 'Africa/Cairo')::date)
  AND (lower(p.login)=$1 OR lower(p.email)=$1) LIMIT 2`,
          [i.login],
        )
        if (found.length !== 1) return { outcome: 'issued' as const, receipt: i.receipt }
        const { id: actor, phone } = found[0]
        // A new recovery replaces any open one.
        await m.query(
          `update invitation set expires_at=now(),updated_at=now(),version=version+1
 where actor=$1 AND purpose='recovery' AND used_at IS NULL AND expires_at>now()`,
          [actor],
        )
        await m.query(
          `insert into invitation(id,actor,purpose,token_hash,expires_at) values($1,$2,'recovery',$3,$4)`,
          [i.receipt.id, actor, i.recovery.digest, i.recovery.expires],
        )
        let sent = true
        try {
          await i.deliver(phone)
        } catch {
          // Reported only in the audit trail. The caller must not learn that the account exists.
          sent = false
        }
        await m.query(
          `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,$3,'invitation',$4,$5,$6,now())`,
          [
            randomUUID(),
            actor,
            sent ? 'staff_recover_request' : 'staff_recover_delivery_failed',
            i.receipt.id,
            JSON.stringify({ delivered: sent }),
            i.correlation,
          ],
        )
        return { outcome: 'issued' as const, receipt: i.receipt }
      })
    } catch (e) {
      if (!(e instanceof Replay)) throw e
    }
    const prior = await this.db.query(
      `select request_hash,result from dedup where scope='post_auth_recover' AND key=$1`,
      [i.key],
    )
    if (prior[0]?.request_hash !== i.requestHash || !prior[0].result)
      return { outcome: 'conflict' as const, receipt: i.receipt }
    return { outcome: 'replay' as const, receipt: prior[0].result }
  }
}
