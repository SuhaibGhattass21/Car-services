import { createHash, randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Activated, Activations } from '../application/activate-staff'

export class PostgresActivations implements Activations {
  constructor(private readonly db: DataSource) {}
  activate(i: Parameters<Activations['activate']>[0]): Promise<Activated> {
    // The replay record keys on the invitation digest only. Passwords and enrollment tokens are never stored in it.
    const requestHash = createHash('sha256')
      .update('post_auth_activate\n' + i.invitation)
      .digest('hex')
    return this.db
      .transaction(async (m) => {
        const claimed = await m.query(
          `insert into dedup(id,scope,key,request_hash,result,expires)
 values($1,'post_auth_activate',$2,$3,'{"status":"activated"}',now()+interval '24 hours')
 on conflict (scope,key) do nothing returning id`,
          [randomUUID(), i.key, requestHash],
        )
        if (claimed.length === 0) return 'replay' as const
        const inv = await m.query(
          `select v.id,v.actor from invitation v join principal p ON p.id=v.actor
 where v.token_hash=$1 AND v.purpose='activation' AND v.used_at IS NULL AND v.expires_at>now()
 AND p.state='pending' AND p.kind IN ('staff','contractor') for update of v`,
          [i.invitation],
        )
        if (inv.length === 0) {
          throw new Rollback()
        }
        const { id, actor } = inv[0]
        await m.query(
          `update invitation set used_at=now(),updated_at=now(),version=version+1 where id=$1`,
          [id],
        )
        await m.query(
          `update principal set password_hash=$2,updated_at=now(),version=version+1 where id=$1`,
          [actor, i.passwordHash],
        )
        await m.query(
          `insert into invitation(id,actor,purpose,token_hash,expires_at) values($1,$2,'activation',$3,$4)`,
          [randomUUID(), actor, i.enrollment, i.enrollmentExpires],
        )
        await m.query(
          `insert into audit_event(id,actor,action,target_type,target,correlation,occurred)
 values($1,$2,'staff_activate','principal',$2,$3,now())`,
          [randomUUID(), actor, i.correlation],
        )
        return 'activated' as const
      })
      .catch((e) => {
        if (e instanceof Rollback) return 'invalid' as const
        throw e
      })
  }
}
class Rollback extends Error {}
