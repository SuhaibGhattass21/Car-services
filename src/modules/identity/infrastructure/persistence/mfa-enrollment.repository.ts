import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Redis } from 'ioredis'
import type { Enrolled, MfaEnrollmentPort } from '../../application/ports/enroll-mfa.port'

class Rollback extends Error {
  constructor(readonly result: Enrolled) {
    super('rollback')
  }
}
export class MfaEnrollmentRepository implements MfaEnrollmentPort {
  constructor(
    private readonly db: DataSource,
    private readonly redis: Redis,
  ) {}
  async firstUse(principal: string, step: number) {
    // Same key as sign-in, so the code used to enroll cannot also be used to sign in.
    return (await this.redis.set(`mfa:used:${principal}:${step}`, '1', 'EX', 120, 'NX')) === 'OK'
  }
  async enroll(i: Parameters<MfaEnrollmentPort['enroll']>[0]): Promise<Enrolled> {
    try {
      return await this.db.transaction(async (m) => {
        const row = await m.query(
          `select mfa_secret_cipher from principal where id=$1 AND state='active' AND kind IN ('staff','contractor') for update`,
          [i.principal],
        )
        if (!row[0]) return { status: 'gone' } as const
        if (row[0].mfa_secret_cipher !== null) return { status: 'already' } as const
        const claimed = await m.query(
          `insert into dedup(id,scope,key,request_hash,result,expires)
 values($1,'post_auth_mfa_enroll',$2,$3,'{"status":"enrolled"}',now()+interval '24 hours')
 on conflict (scope,key) do nothing returning id`,
          [randomUUID(), i.key, i.requestHash],
        )
        if (claimed.length === 0) throw new Rollback({ status: 'replay' })
        const [prin] = (await m.query(
          `update principal set mfa_secret_cipher=$2,updated_at=now(),version=version+1 where id=$1 returning version`,
          [i.principal, i.cipher],
        )) as [{ version: number }[], number]
        // The session that proved possession now counts as second-factor verified.
        const [sess] = (await m.query(
          `update session_record set mfa_at=now(),updated_at=now(),version=version+1
 where id=$1 AND actor=$2 AND revoked_at IS NULL AND expires_at>now() returning id`,
          [i.session, i.principal],
        )) as [{ id: string }[], number]
        if (!sess[0]) throw new Rollback({ status: 'gone' })
        await m.query(
          `insert into audit_event(id,actor,action,target_type,target,correlation,occurred)
 values($1,$2,'mfa_enroll','principal',$2,$3,now())`,
          [randomUUID(), i.principal, i.correlation],
        )
        return { status: 'enrolled', version: prin[0].version } as const
      })
    } catch (e) {
      if (e instanceof Rollback) return e.result
      throw e
    }
  }
}
