import { createHash, randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Redis } from 'ioredis'
import type { ChallengePort } from '../../application/ports/issue-challenge.port'

const LIMIT = 5,
  WINDOW_SECONDS = 900 // Proposed throttle. Not an approved policy.
class Replay extends Error {}

export class ChallengeRepository implements ChallengePort {
  constructor(
    private readonly db: DataSource,
    private readonly redis: Redis,
  ) {}
  async allowed(phone: string) {
    const k = 'otp:phone:' + createHash('sha256').update(phone).digest('hex').slice(0, 32)
    const n = await this.redis.incr(k)
    if (n === 1) await this.redis.expire(k, WINDOW_SECONDS)
    return n <= LIMIT
  }
  async issue(i: Parameters<ChallengePort['issue']>[0]) {
    const { phone, purpose } = i.request
    const requestHash = createHash('sha256')
      .update(`post_auth_challenges\n${purpose}\n${phone}`)
      .digest('hex')
    const fresh = { challenge_id: i.id, expires_at: i.expires.toISOString() }
    try {
      return await this.db.transaction(async (m) => {
        const claimed = await m.query(
          `insert into dedup(id,scope,key,request_hash,result,expires)
 values($1,'post_auth_challenges',$2,$3,null,now()+interval '24 hours')
 on conflict (scope,key) do nothing returning id`,
          [randomUUID(), i.key, requestHash],
        )
        if (claimed.length === 0) throw new Replay()
        const known = await m.query(`select id,kind,state from principal where phone=$1`, [phone])
        const customer = known.find(
          (p: { kind: string; state: string }) => p.kind === 'customer' && p.state === 'active',
        )
        const send = purpose === 'login' ? !!customer : known.length === 0
        // A fresh challenge replaces earlier open ones for the same phone and purpose.
        await m.query(
          `update challenge set expires_at=now(),updated_at=now(),version=version+1
 where phone=$1 AND purpose=$2 AND consumed_at IS NULL AND expires_at>now()`,
          [phone, purpose],
        )
        await m.query(
          `insert into challenge(id,actor,phone,purpose,code_hash,expires_at,attempts) values($1,$2,$3,$4,$5,$6,0)`,
          [
            i.id,
            purpose === 'login' ? (customer?.id ?? null) : null,
            phone,
            purpose,
            i.digest,
            i.expires,
          ],
        )
        if (send) await i.deliver(phone)
        await m.query(
          `update dedup set result=$2::jsonb,updated_at=now() where scope='post_auth_challenges' AND key=$1`,
          [i.key, JSON.stringify(fresh)],
        )
        return { outcome: 'issued' as const, result: fresh }
      })
    } catch (e) {
      if (!(e instanceof Replay)) throw e
    }
    const prior = await this.db.query(
      `select request_hash,result from dedup where scope='post_auth_challenges' AND key=$1`,
      [i.key],
    )
    if (prior[0]?.request_hash !== requestHash || !prior[0].result)
      return { outcome: 'conflict' as const, result: fresh }
    return { outcome: 'replay' as const, result: prior[0].result }
  }
}
