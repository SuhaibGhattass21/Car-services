import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  DelegationRefusal,
  DelegationPort,
  PrepareOutcome,
  RevokeOutcome,
} from '../../application/ports/delegation.port'
import { MAX_OPEN_INTENTS } from '../../domain/rules/delegation.rules'

const stop = (outcome: DelegationRefusal) =>
  new Stop<PrepareOutcome & RevokeOutcome>({ outcome } as never)

export class RepresentativeRepository implements DelegationPort {
  constructor(private readonly db: DataSource) {}
  prepare(i: Parameters<DelegationPort['prepare']>[0]) {
    const scope = 'post_representatives_prepare',
      v = i.value
    return stopping<PrepareOutcome>(this.db, async (m) => {
      const me = (
        await m.query(
          `select c.id,p.phone from customer c join principal p on p.id=c.actor where c.actor=$1`,
          [i.actor],
        )
      )[0]
      if (!me) throw stop('not_found')
      await claimKey<{ authorization: string }>(m, scope, i.key, i.requestHash, null)
      // Only the vehicle's current owner can name someone to act on it.
      if (
        !(
          await m.query(`select 1 from ownership where vehicle=$1 AND customer=$2 AND ends IS NULL`, [
            v.vehicle,
            me.id,
          ])
        )[0]
      )
        throw stop('not_found')
      if (v.phone === me.phone) throw stop('own_phone')
      await m.query(`select pg_advisory_xact_lock(hashtext($1))`, ['intent:' + v.vehicle])
      const open = await m.query(
        `select phone from delegation_intent where owner=$1 AND vehicle=$2 AND request IS NULL AND revoked IS NULL`,
        [me.id, v.vehicle],
      )
      if (open.some((r: { phone: string }) => r.phone === v.phone)) throw stop('exists')
      if (open.length >= MAX_OPEN_INTENTS) throw stop('limit')
      await m.query(
        `insert into delegation_intent(id,owner,vehicle,name,phone,pickup,collection) values($1,$2,$3,$4,$5,$6,$7)`,
        [i.id, me.id, v.vehicle, v.name, v.phone, v.pickup, v.collection],
      )
      // The log keeps what was allowed, not who the delegate is.
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'representative_prepare','delegation_intent',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.actor,
          i.id,
          JSON.stringify({ vehicle: v.vehicle, pickup: v.pickup, collection: v.collection }),
          randomUUID(),
        ],
      )
      const receipt = { authorization: i.id }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  revoke(i: Parameters<DelegationPort['revoke']>[0]) {
    const scope = 'post_representatives_id_revoke'
    return stopping<RevokeOutcome>(this.db, async (m) => {
      const me = (await m.query(`select id from customer where actor=$1`, [i.actor]))[0]
      if (!me) throw stop('not_found')
      // The id is a live representative, or a prepared authorization that nobody has used yet or that was used.
      const rep = (
        await m.query(
          `select id,version,revoked_at from representative where id=$1 AND owner=$2 for update`,
          [i.id, me.id],
        )
      )[0]
      const intent = rep
        ? null
        : (
            await m.query(
              `select id,version,revoked,request from delegation_intent where id=$1 AND owner=$2 for update`,
              [i.id, me.id],
            )
          )[0]
      if (!rep && !intent) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      const row = rep ?? intent
      if (row.version !== i.version) throw stop('stale')
      if (rep ? rep.revoked_at : intent.revoked) throw stop('revoked')
      let version: number
      if (rep) {
        const [u] = (await m.query(
          `update representative set revoked_at=now(),updated_at=now(),version=version+1 where id=$1 returning version`,
          [rep.id],
        )) as [{ version: number }[], number]
        version = u[0].version
      } else {
        const [u] = (await m.query(
          `update delegation_intent set revoked=now(),updated_at=now(),version=version+1 where id=$1 returning version`,
          [intent.id],
        )) as [{ version: number }[], number]
        version = u[0].version
        // A used authorization takes its representative with it.
        if (intent.request)
          await m.query(
            `update representative set revoked_at=now(),updated_at=now(),version=version+1
 where owner=$1 AND request=$2 AND revoked_at IS NULL`,
            [me.id, intent.request],
          )
      }
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,correlation,occurred)
 values($1,$2,'representative_revoke',$3,$4,$5,now())`,
        [randomUUID(), i.actor, rep ? 'representative' : 'delegation_intent', i.id, i.correlation],
      )
      const receipt: Receipt = { id: i.id, version, state: 'revoked', correlation: i.correlation }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
