import { createHash, randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Redis } from 'ioredis'
import type { Issued, StaffAuthPort, StaffRecord } from '../../application/ports/staff-login.port'

const LIMIT = 5,
  WINDOW_SECONDS = 900
const fp = (login: string) => createHash('sha256').update(login).digest('hex').slice(0, 32)

export class StaffAuthRepository implements StaffAuthPort {
  constructor(
    private readonly db: DataSource,
    private readonly redis: Redis,
  ) {}
  async find(login: string): Promise<StaffRecord | null> {
    const rows = await this.db.query(
      `select p.id principal,p.password_hash,p.mfa_secret_cipher mfa_cipher,s.phone,
 (p.kind='staff' AND p.state='active' AND s.active AND s.employment IN ('employee','contractor')
  AND s.start_date <= (now() at time zone 'Africa/Cairo')::date
  AND (s.end_date IS NULL OR s.end_date >= (now() at time zone 'Africa/Cairo')::date)) eligible,
 coalesce((select array_agg(r.code) from staff_role sr join role r ON r.id=sr.role
  where sr.staff=s.id AND r.active AND sr.starts<=now() AND (sr.ends IS NULL OR sr.ends>now())),'{}') roles
 from principal p join staff s ON s.actor=p.id
 where p.kind='staff' AND (lower(p.login)=$1 OR lower(p.email)=$1) LIMIT 2`,
      [login],
    )
    return rows.length === 1 ? rows[0] : null
  }
  async blocked(login: string) {
    return Number((await this.redis.get('login:fail:' + fp(login))) ?? 0) >= LIMIT
  }
  async failed(login: string) {
    const k = 'login:fail:' + fp(login)
    if ((await this.redis.incr(k)) === 1) await this.redis.expire(k, WINDOW_SECONDS)
  }
  async cleared(login: string) {
    await this.redis.del('login:fail:' + fp(login))
  }
  async codeAllowed(login: string) {
    const k = 'login:code:' + fp(login)
    const n = await this.redis.incr(k)
    if (n === 1) await this.redis.expire(k, WINDOW_SECONDS)
    return n <= LIMIT
  }
  sendCode(i: Parameters<StaffAuthPort['sendCode']>[0]) {
    return this.db.transaction(async (m) => {
      // Sign-in codes are step_up challenges targeted at the principal. A new one replaces open ones.
      await m.query(
        `update challenge set expires_at=now(),updated_at=now(),version=version+1
 where actor=$1 AND purpose='step_up' AND target=$1 AND consumed_at IS NULL AND expires_at>now()`,
        [i.principal],
      )
      const phone = await m.query(`select phone from staff where actor=$1`, [i.principal])
      await m.query(
        `insert into challenge(id,actor,phone,purpose,target,code_hash,expires_at,attempts)
 values($1,$2,$3,'step_up',$2,$4,$5,0)`,
        [i.challenge.id, i.principal, phone[0].phone, i.challenge.digest, i.challenge.expires],
      )
      await i.deliver()
    })
  }
  async redeemCode(principal: string, matches: (challenge: string, stored: string) => boolean) {
    // The commit keeps the burned attempt even when the code is wrong.
    return this.db.transaction(async (m) => {
      const open = await m.query(
        `select id,code_hash from challenge
 where actor=$1 AND purpose='step_up' AND target=$1 AND consumed_at IS NULL AND expires_at>now() AND attempts<5
 order by created_at desc limit 1 for update`,
        [principal],
      )
      if (!open[0]) return false
      if (!matches(open[0].id, open[0].code_hash)) {
        await m.query(
          `update challenge set attempts=attempts+1,updated_at=now(),version=version+1 where id=$1`,
          [open[0].id],
        )
        return false
      }
      await m.query(
        `update challenge set consumed_at=now(),updated_at=now(),version=version+1 where id=$1`,
        [open[0].id],
      )
      return true
    })
  }
  async firstUse(principal: string, step: number) {
    return (await this.redis.set(`mfa:used:${principal}:${step}`, '1', 'EX', 120, 'NX')) === 'OK'
  }
  issue(i: Parameters<StaffAuthPort['issue']>[0]): Promise<Issued> {
    // Canonical input is the login only. The password and tokens never reach replay history.
    const requestHash = createHash('sha256')
      .update('post_auth_staff\n' + i.login)
      .digest('hex')
    return this.db.transaction(async (m) => {
      const claimed = await m.query(
        `insert into dedup(id,scope,key,request_hash,result,expires)
 values($1,'post_auth_staff',$2,$3,'{"status":"issued"}',now()+interval '24 hours')
 on conflict (scope,key) do nothing returning id`,
        [randomUUID(), i.key, requestHash],
      )
      if (claimed.length === 0) {
        const prior = await m.query(
          `select request_hash from dedup where scope='post_auth_staff' AND key=$1`,
          [i.key],
        )
        return prior[0]?.request_hash === requestHash ? 'replay' : 'conflict'
      }
      const id = randomUUID()
      await m.query(
        `insert into session_record(id,actor,device,token_hash,expires_at,mfa_at)
 values($1,$2,$3,$4,$5,CASE WHEN $6 THEN now() END)`,
        [id, i.principal, i.device, i.hash, i.expires, i.mfa],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'staff_sign_in','session_record',$3,$4,$5,now())`,
        [randomUUID(), i.principal, id, JSON.stringify({ mfa: i.mfa }), i.correlation],
      )
      return 'issued' as const
    })
  }
}
