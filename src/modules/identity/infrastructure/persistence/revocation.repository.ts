import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { RevocationPort, RevokeResult } from '../../application/ports/logout.port'

export class RevocationRepository implements RevocationPort {
  constructor(private readonly db: DataSource) {}
  revoke(i: {
    session: string
    principal: string
    key: string
    requestHash: string
    correlation: string
  }): Promise<RevokeResult> {
    return this.db
      .transaction(async (m) => {
        const claimed = await m.query(
          `insert into dedup(id,scope,key,request_hash,result,expires)
 values($1,'post_auth_logout',$2,$3,'{"status":"revoked"}',now()+interval '24 hours')
 on conflict (scope,key) do nothing returning id`,
          [randomUUID(), i.key, i.requestHash],
        )
        if (claimed.length === 0) return { status: 'replay' } as const
        // TypeORM returns [rows, count] for UPDATE ... RETURNING.
        const [done] = (await m.query(
          `update session_record set revoked_at=now(), version=version+1, updated_at=now()
 where id=$1 AND actor=$2 AND revoked_at IS NULL returning version`,
          [i.session, i.principal],
        )) as [{ version: number }[], number]
        // A concurrent logout already revoked it. Roll back the claim so nothing is recorded twice.
        if (!done[0]) throw new Gone()
        await m.query(
          `insert into audit_event(id,actor,action,target_type,target,correlation,occurred)
 values($1,$2,'sign_out','session_record',$3,$4,now())`,
          [randomUUID(), i.principal, i.session, i.correlation],
        )
        return { status: 'revoked', version: done[0].version } as const
      })
      .catch((e) => {
        if (e instanceof Gone) return { status: 'gone' } as const
        throw e
      })
  }
}
class Gone extends Error {}
