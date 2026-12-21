import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Rotated, RotationPort } from '../../application/ports/refresh.port'

class Gone extends Error {}

export class RotationRepository implements RotationPort {
  constructor(private readonly db: DataSource) {}
  rotate(i: Parameters<RotationPort['rotate']>[0]): Promise<Rotated> {
    return this.db
      .transaction(async (m) => {
        const claimed = await m.query(
          `insert into dedup(id,scope,key,request_hash,result,expires)
 values($1,'post_auth_refresh',$2,$3,'{"status":"rotated"}',now()+interval '24 hours')
 on conflict (scope,key) do nothing returning id`,
          [randomUUID(), i.key, i.requestHash],
        )
        if (claimed.length === 0) return 'replay' as const
        // The conditional update makes the old token single use even under concurrent refreshes.
        const [old] = (await m.query(
          `update session_record set revoked_at=now(),updated_at=now(),version=version+1
 where id=$1 AND actor=$2 AND revoked_at IS NULL AND expires_at>now() returning device,mfa_at`,
          [i.session, i.principal],
        )) as [{ device: string; mfa_at: Date | null }[], number]
        if (!old[0]) throw new Gone()
        const id = randomUUID()
        await m.query(
          `insert into session_record(id,actor,device,token_hash,expires_at,mfa_at) values($1,$2,$3,$4,$5,$6)`,
          [id, i.principal, old[0].device, i.hash, i.expires, old[0].mfa_at],
        )
        await m.query(
          `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'session_refresh','session_record',$3,$4,$5,now())`,
          [randomUUID(), i.principal, id, JSON.stringify({ previous: i.session }), i.correlation],
        )
        return 'rotated' as const
      })
      .catch((e) => {
        if (e instanceof Gone) return 'gone' as const
        throw e
      })
  }
}
