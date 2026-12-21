import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { SessionRevocationPort, SessionRevoked } from '../../application/ports/revoke-session.port'

class Rollback extends Error {
  constructor(readonly result: SessionRevoked) {
    super('rollback')
  }
}
export class SessionRevocationRepository implements SessionRevocationPort {
  constructor(private readonly db: DataSource) {}
  async revoke(i: Parameters<SessionRevocationPort['revoke']>[0]): Promise<SessionRevoked> {
    try {
      return await this.db.transaction(async (m) => {
        const row = await m.query(
          `select version from session_record where id=$1 AND actor=$2 AND revoked_at IS NULL AND expires_at>now() for update`,
          [i.target, i.principal],
        )
        if (!row[0]) return { status: 'not_found' } as const
        if (row[0].version !== i.version) return { status: 'stale' } as const
        // Claimed after the checks, so a missing or stale session never spends the key.
        const claimed = await m.query(
          `insert into dedup(id,scope,key,request_hash,result,expires)
 values($1,'post_auth_sessions_id_revoke',$2,$3,'{"status":"revoked"}',now()+interval '24 hours')
 on conflict (scope,key) do nothing returning id`,
          [randomUUID(), i.key, i.requestHash],
        )
        if (claimed.length === 0) throw new Rollback({ status: 'replay' })
        const [done] = (await m.query(
          `update session_record set revoked_at=now(),updated_at=now(),version=version+1 where id=$1 returning version`,
          [i.target],
        )) as [{ version: number }[], number]
        const [pushes] = (await m.query(
          `update push_device set revoked_at=now(),updated_at=now(),version=version+1
 where session=$1 AND actor=$2 AND revoked_at IS NULL returning id`,
          [i.target, i.principal],
        )) as [{ id: string }[], number]
        await m.query(
          `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'session_revoke','session_record',$3,$4,$5,now())`,
          [
            randomUUID(),
            i.principal,
            i.target,
            JSON.stringify({ push_devices: pushes.length }),
            i.correlation,
          ],
        )
        return {
          status: 'revoked',
          version: done[0].version,
          related: pushes.map((p) => p.id),
        } as const
      })
    } catch (e) {
      if (e instanceof Rollback) return e.result
      throw e
    }
  }
}
