import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { endAccess } from '../../../identity/infrastructure/persistence/end-access.repository'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { PhoneChangePort, PhoneOutcome } from '../../application/ports/phone-change.port'

const SCOPE = 'post_me_phone'
const stop = (outcome: 'same_phone' | 'taken') => new Stop<PhoneOutcome>({ outcome } as PhoneOutcome)
const MAX_ATTEMPTS = 5

export class PhoneChangeRepository implements PhoneChangePort {
  constructor(private readonly db: DataSource) {}
  change(i: Parameters<PhoneChangePort['change']>[0]) {
    return stopping<PhoneOutcome>(this.db, async (m) => {
      const me = (
        await m.query(
          `select p.id,p.phone,c.id customer from principal p join customer c on c.actor=p.id
 where p.id=$1 AND p.kind='customer' AND p.state='active' for update of p`,
          [i.principal],
        )
      )[0]
      if (!me) return { outcome: 'no_customer' }
      // The challenges are spent on success, so a replay is answered from the saved key first.
      const prior = (
        await m.query(`select request_hash,result from dedup where scope=$1 AND key=$2`, [SCOPE, i.key])
      )[0]
      if (prior)
        return prior.request_hash === i.requestHash && prior.result
          ? { outcome: 'replay', receipt: prior.result as Receipt }
          : { outcome: 'conflict' }
      // Current phone: a step-up code issued to this customer's own number.
      const old = (
        await m.query(
          `select id,code_hash from challenge where id=$1 AND purpose='step_up' AND actor=$2 AND phone=$3
 AND target IS NULL AND consumed_at IS NULL AND expires_at>now() AND attempts<$4 for update`,
          [i.oldChallenge, me.id, me.phone, MAX_ATTEMPTS],
        )
      )[0]
      // New phone: a registration code for that number, which proves the customer holds it.
      const fresh = (
        await m.query(
          `select id,code_hash from challenge where id=$1 AND purpose='register' AND phone=$2
 AND consumed_at IS NULL AND expires_at>now() AND attempts<$3 for update`,
          [i.newChallenge, i.newPhone, MAX_ATTEMPTS],
        )
      )[0]
      if (!old || !fresh) return { outcome: 'invalid' }
      // A wrong code burns an attempt, and that count must survive, so this path commits.
      for (const [row, ok] of [
        [old, i.matchesOld(old.id, old.code_hash)],
        [fresh, i.matchesNew(fresh.id, fresh.code_hash)],
      ] as const)
        if (!ok) {
          await m.query(
            `update challenge set attempts=attempts+1,updated_at=now(),version=version+1 where id=$1`,
            [row.id],
          )
          return { outcome: 'invalid' }
        }
      // Only someone who proved the new number learns whether it is taken.
      if (me.phone === i.newPhone) throw stop('same_phone')
      await m.query(`select pg_advisory_xact_lock(hashtext($1))`, ['phone:' + i.newPhone])
      if ((await m.query(`select 1 from principal where phone=$1`, [i.newPhone]))[0]) throw stop('taken')
      await claimKey<Receipt>(m, SCOPE, i.key, i.requestHash, null)
      await m.query(
        `update challenge set consumed_at=now(),updated_at=now(),version=version+1 where id=any($1)`,
        [[old.id, fresh.id]],
      )
      await m.query(
        `update principal set phone=$2,verified_at=now(),updated_at=now(),version=version+1 where id=$1`,
        [me.id, i.newPhone],
      )
      const [upd] = (await m.query(
        `update customer set updated_at=now(),version=version+1 where id=$1 returning version`,
        [me.customer],
      )) as [{ version: number }[], number]
      // Every earlier session ends, this one included. The customer signs in again on the new number.
      const ended = await endAccess(m, me.id)
      // The numbers themselves stay out of the log.
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'phone_change','customer',$3,$4,$5,now())`,
        [
          randomUUID(),
          me.id,
          me.customer,
          JSON.stringify({ sessions_ended: ended.sessions }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: me.customer,
        version: upd[0].version,
        state: 'changed',
        correlation: i.correlation,
      }
      await saveReceipt(m, SCOPE, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
