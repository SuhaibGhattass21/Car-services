import { createHash, randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Redis } from 'ioredis'
import type { Issued, StaffAuth, StaffRecord } from '../application/staff-login'

const LIMIT = 5,
  WINDOW_SECONDS = 900
const fp = (login: string) => createHash('sha256').update(login).digest('hex').slice(0, 32)

export class PostgresStaffAuth implements StaffAuth {
  constructor(
    private readonly db: DataSource,
    private readonly redis: Redis,
  ) {}
  async find(login: string): Promise<StaffRecord | null> {
    const rows = await this.db.query(
      `select p.id principal,p.password_hash,p.mfa_secret_cipher mfa_cipher,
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
  async firstUse(principal: string, step: number) {
    return (await this.redis.set(`mfa:used:${principal}:${step}`, '1', 'EX', 120, 'NX')) === 'OK'
  }
  issue(i: Parameters<StaffAuth['issue']>[0]): Promise<Issued> {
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
