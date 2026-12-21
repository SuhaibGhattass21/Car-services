import { createHash, randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { FactorResult, FactorPort } from '../../application/ports/activate-factor.port'

const MAX_ATTEMPTS = 5 // Proposed. Not an approved policy.
class Rollback extends Error {}

export class FactorRepository implements FactorPort {
  constructor(private readonly db: DataSource) {}
  bind(i: Parameters<FactorPort['bind']>[0]): Promise<FactorResult> {
    return this.db
      .transaction(async (m) => {
        const row = await m.query(
          `select v.id,v.actor,c.id challenge,c.code_hash,c.attempts
 from invitation v join principal p ON p.id=v.actor
 join challenge c ON c.target=v.id AND c.purpose='step_up' AND c.actor=v.actor
 where v.token_hash=$1 AND v.purpose='activation' AND v.used_at IS NULL AND v.expires_at>now()
 AND p.state='pending' AND p.kind IN ('staff','contractor')
 AND c.consumed_at IS NULL AND c.expires_at>now() AND c.attempts<$2
 for update of v,c`,
          [i.enrollment, MAX_ATTEMPTS],
        )
        if (row.length === 0) return 'invalid' as const
        const { id, actor, challenge, code_hash } = row[0]
        if (!i.matches(challenge, code_hash)) {
          await m.query(
            `update challenge set attempts=attempts+1,updated_at=now(),version=version+1 where id=$1`,
            [challenge],
          )
          return 'invalid' as const
        }
        // Claimed last so that wrong codes never use up an Idempotency-Key.
        const requestHash = createHash('sha256')
          .update('post_auth_activation_factor\n' + i.enrollment)
          .digest('hex')
        const claimed = await m.query(
          `insert into dedup(id,scope,key,request_hash,result,expires)
 values($1,'post_auth_activation_factor',$2,$3,'{"activated":true}',now()+interval '24 hours')
 on conflict (scope,key) do nothing returning id`,
          [randomUUID(), i.key, requestHash],
        )
        if (claimed.length === 0) throw new Rollback()
        await m.query(
          `update challenge set consumed_at=now(),updated_at=now(),version=version+1 where id=$1`,
          [challenge],
        )
        await m.query(
          `update invitation set used_at=now(),updated_at=now(),version=version+1 where id=$1`,
          [id],
        )
        await m.query(
          `update principal set state='active',verified_at=now(),updated_at=now(),version=version+1 where id=$1`,
          [actor],
        )
        await m.query(
          `insert into audit_event(id,actor,action,target_type,target,correlation,occurred)
 values($1,$2,'staff_factor_bound','principal',$2,$3,now())`,
          [randomUUID(), actor, i.correlation],
        )
        return 'activated' as const
      })
      .catch((e) => {
        if (e instanceof Rollback) return 'replay' as const
        throw e
      })
  }
}
