import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { IdentityOutcome, Identities } from '../application/identities'
import type { Receipt } from '../application/roles'
import { claimKey, saveReceipt, Stop, stopping } from './idempotent'

const stop = (outcome: Exclude<IdentityOutcome['outcome'], 'done' | 'replay'>) =>
  new Stop<IdentityOutcome>({ outcome } as IdentityOutcome)

export class PostgresIdentities implements Identities {
  constructor(private readonly db: DataSource) {}
  create(i: Parameters<Identities['create']>[0]) {
    return stopping<IdentityOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, 'post_identities', i.key, i.requestHash, i.receipt)
      // Emails have no unique index, so creations are serialized to keep logins and emails unambiguous.
      await m.query(`select pg_advisory_xact_lock(hashtext('post_identities'))`)
      // Sign-in matches either the login or the email, so neither may collide with the other.
      const taken = await m.query(
        `select 1 from principal where lower(login)=ANY($1::text[]) OR lower(email)=ANY($1::text[]) limit 1`,
        [[i.value.login, i.value.email]],
      )
      if (taken[0]) throw stop('duplicate')
      await m.query(`insert into principal(id,kind,login,email,state) values($1,$2,$3,$4,'pending')`, [
        i.id,
        i.value.kind,
        i.value.login,
        i.value.email,
      ])
      await m.query(
        `insert into invitation(id,actor,purpose,token_hash,expires_at) values($1,$2,'activation',$3,$4)`,
        [randomUUID(), i.id, i.invitation.digest, i.invitation.expires],
      )
      // Sent before commit: a failed send rolls everything back, key included.
      await i.deliver()
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'identity_create','principal',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.actor,
          i.id,
          JSON.stringify({ kind: i.value.kind, login: i.value.login }),
          i.correlation,
        ],
      )
      return { outcome: 'done', receipt: i.receipt }
    })
  }
  disable(i: Parameters<Identities['disable']>[0]) {
    return stopping<IdentityOutcome>(this.db, async (m) => {
      const p = (
        await m.query(
          `select id,version,state from principal where id=$1 AND kind IN ('staff','contractor') for update`,
          [i.id],
        )
      )[0]
      if (!p) throw stop('not_found')
      await claimKey<Receipt>(m, 'post_identities_id_disable', i.key, i.requestHash, null)
      if (p.version !== i.version) throw stop('stale')
      if (p.id === i.actor) throw stop('self_disable')
      if (!['pending', 'active'].includes(p.state)) throw stop('invalid_state')
      const [upd] = (await m.query(
        `update principal set state='suspended',updated_at=now(),version=version+1 where id=$1 returning version`,
        [i.id],
      )) as [{ version: number }[], number]
      // Roles end now. An assignment that has not started yet is voided by ending it at its start.
      const [roles] = (await m.query(
        `update staff_role set ends=greatest(starts,now()),updated_at=now(),version=version+1
 where staff IN (select id from staff where actor=$1) AND (ends IS NULL OR ends>now()) returning id`,
        [i.id],
      )) as [{ id: string }[], number]
      const [sessions] = (await m.query(
        `update session_record set revoked_at=now(),updated_at=now(),version=version+1
 where actor=$1 AND revoked_at IS NULL returning id`,
        [i.id],
      )) as [{ id: string }[], number]
      await m.query(
        `update push_device set revoked_at=now(),updated_at=now(),version=version+1 where actor=$1 AND revoked_at IS NULL`,
        [i.id],
      )
      // Unused invitations and open codes die with the identity.
      await m.query(
        `update invitation set expires_at=now(),updated_at=now(),version=version+1
 where actor=$1 AND used_at IS NULL AND expires_at>now()`,
        [i.id],
      )
      await m.query(
        `update challenge set expires_at=now(),updated_at=now(),version=version+1
 where actor=$1 AND consumed_at IS NULL AND expires_at>now()`,
        [i.id],
      )
      // Claimed work goes back to its queue (transition task claimed -> queued on suspension).
      const [tasks] = (await m.query(
        `update task set state='queued',owner=NULL,claimed=NULL,updated_at=now(),version=version+1
 where state='claimed' AND owner IN (select id from staff where actor=$1) returning id`,
        [i.id],
      )) as [{ id: string }[], number]
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,reason,correlation,occurred)
 values($1,$2,'identity_disable','principal',$3,$4,$5,$6,$7,now())`,
        [
          randomUUID(),
          i.actor,
          i.id,
          JSON.stringify({ state: p.state }),
          JSON.stringify({
            state: 'suspended',
            roles_ended: roles.length,
            sessions_revoked: sessions.length,
            tasks_requeued: tasks.length,
          }),
          i.reason,
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: i.id,
        version: upd[0].version,
        state: 'suspended',
        correlation: i.correlation,
      }
      await saveReceipt(m, 'post_identities_id_disable', i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
