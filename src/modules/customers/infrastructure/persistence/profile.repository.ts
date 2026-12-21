import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { ProfileOutcome, ProfilePort } from '../../application/ports/profile.port'

const stop = (outcome: 'not_found' | 'stale' | 'no_change') =>
  new Stop<ProfileOutcome>({ outcome } as ProfileOutcome)
const SCOPE = 'patch_me_profile'

export class ProfileRepository implements ProfilePort {
  constructor(private readonly db: DataSource) {}
  async find(principal: string) {
    const r = (
      await this.db.query(
        `select c.full_name,p.phone,p.email,c.version from customer c join principal p on p.id=c.actor
 where p.id=$1 AND p.kind='customer'`,
        [principal],
      )
    )[0]
    if (r && r.email === null) delete r.email
    return r ?? null
  }
  patch(i: Parameters<ProfilePort['patch']>[0]) {
    const v = i.value
    return stopping<ProfileOutcome>(this.db, async (m) => {
      const row = (
        await m.query(
          `select c.id,c.version,c.full_name,p.email from customer c join principal p on p.id=c.actor
 where p.id=$1 AND p.kind='customer' for update of c,p`,
          [i.actor],
        )
      )[0]
      if (!row) throw stop('not_found')
      await claimKey<Receipt>(m, SCOPE, i.key, i.requestHash, null)
      if (i.version !== undefined && row.version !== i.version) throw stop('stale')
      const nameChanged = v.full_name !== undefined && v.full_name !== row.full_name,
        emailChanged = v.email !== undefined && v.email !== row.email
      if (!nameChanged && !emailChanged) throw stop('no_change')
      if (emailChanged)
        await m.query(`update principal set email=$2,updated_at=now(),version=version+1 where id=$1`, [
          i.actor,
          v.email,
        ])
      const [upd] = (await m.query(
        `update customer set full_name=$2,updated_at=now(),version=version+1 where id=$1 returning version`,
        [row.id, nameChanged ? v.full_name : row.full_name],
      )) as [{ version: number }[], number]
      // Which fields changed, never their values.
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'profile_update','customer',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.actor,
          row.id,
          JSON.stringify({
            fields: [nameChanged && 'full_name', emailChanged && 'email'].filter(Boolean),
          }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: row.id,
        version: upd[0].version,
        state: 'updated',
        correlation: i.correlation,
      }
      await saveReceipt(m, SCOPE, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
