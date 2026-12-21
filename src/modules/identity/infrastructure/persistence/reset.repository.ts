import { createHash, randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Redis } from 'ioredis'
import type { Reset, ResetPort } from '../../application/ports/reset-password.port'

class Rollback extends Error {
  constructor(readonly result: Reset) {
    super('rollback')
  }
}
const fp = (login: string) => createHash('sha256').update(login).digest('hex').slice(0, 32)

export class ResetRepository implements ResetPort {
  constructor(
    private readonly db: DataSource,
    private readonly redis: Redis,
  ) {}
  async reset(i: Parameters<ResetPort['reset']>[0]): Promise<Reset> {
    let logins: string[] = []
    let out: Reset
    try {
      out = await this.db.transaction(async (m) => {
        const inv = await m.query(
          `select v.id,v.actor,p.login,p.email from invitation v
 join principal p ON p.id=v.actor join staff s ON s.actor=p.id
 where v.token_hash=$1 AND v.purpose='recovery' AND v.used_at IS NULL AND v.expires_at>now()
  AND p.kind='staff' AND p.state='active' AND p.password_hash IS NOT NULL AND s.active
  AND s.start_date <= (now() at time zone 'Africa/Cairo')::date
  AND (s.end_date IS NULL OR s.end_date >= (now() at time zone 'Africa/Cairo')::date)
 for update of v`,
          [i.recovery],
        )
        if (!inv[0]) return { status: 'invalid' } as const
        const { id, actor } = inv[0]
        // Claimed after the checks, so an unusable secret never spends the key.
        const claimed = await m.query(
          `insert into dedup(id,scope,key,request_hash,result,expires)
 values($1,'post_auth_reset',$2,$3,'{"status":"reset"}',now()+interval '24 hours')
 on conflict (scope,key) do nothing returning id`,
          [randomUUID(), i.key, i.requestHash],
        )
        if (claimed.length === 0) throw new Rollback({ status: 'replay' })
        await m.query(
          `update invitation set used_at=now(),updated_at=now(),version=version+1 where id=$1`,
          [id],
        )
        // Any other open recovery secret dies with this one. mfa_secret_cipher is deliberately not touched.
        await m.query(
          `update invitation set expires_at=now(),updated_at=now(),version=version+1
 where actor=$1 AND purpose='recovery' AND used_at IS NULL AND expires_at>now()`,
          [actor],
        )
        const [prin] = (await m.query(
          `update principal set password_hash=$2,updated_at=now(),version=version+1 where id=$1 returning version`,
          [actor, i.passwordHash],
        )) as [{ version: number }[], number]
        const [sessions] = (await m.query(
          `update session_record set revoked_at=now(),updated_at=now(),version=version+1
 where actor=$1 AND revoked_at IS NULL returning id`,
          [actor],
        )) as [{ id: string }[], number]
        await m.query(
          `update push_device set revoked_at=now(),updated_at=now(),version=version+1
 where actor=$1 AND revoked_at IS NULL`,
          [actor],
        )
        // Open sign-in codes were issued against the old password.
        await m.query(
          `update challenge set expires_at=now(),updated_at=now(),version=version+1
 where actor=$1 AND purpose='step_up' AND target=$1 AND consumed_at IS NULL AND expires_at>now()`,
          [actor],
        )
        await m.query(
          `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'staff_password_reset','principal',$2,$3,$4,now())`,
          [randomUUID(), actor, JSON.stringify({ sessions_revoked: sessions.length }), i.correlation],
        )
        logins = [inv[0].login, inv[0].email].filter(Boolean).map((l: string) => l.toLowerCase())
        return { status: 'reset', principal: actor, version: prin[0].version } as const
      })
    } catch (e) {
      if (e instanceof Rollback) return e.result
      throw e
    }
    // A reset account should not stay locked out by failures that happened under the old password.
    if (out.status === 'reset')
      await this.redis.del(...logins.map((l) => 'login:fail:' + fp(l))).catch(() => {})
    return out
  }
}
