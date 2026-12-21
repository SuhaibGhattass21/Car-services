import type { EntityManager } from 'typeorm'

/**
 * Takes away everything an identity could still act with: roles, sessions, devices, open invitations
 * and codes, and claimed work (which goes back to its queue). Runs inside the caller's transaction.
 */
export async function endAccess(m: EntityManager, principal: string) {
  // Roles end now. An assignment that has not started yet is voided by ending it at its start.
  const [roles] = (await m.query(
    `update staff_role set ends=greatest(starts,now()),updated_at=now(),version=version+1
 where staff IN (select id from staff where actor=$1) AND (ends IS NULL OR ends>now()) returning id`,
    [principal],
  )) as [{ id: string }[], number]
  const [sessions] = (await m.query(
    `update session_record set revoked_at=now(),updated_at=now(),version=version+1
 where actor=$1 AND revoked_at IS NULL returning id`,
    [principal],
  )) as [{ id: string }[], number]
  await m.query(
    `update push_device set revoked_at=now(),updated_at=now(),version=version+1 where actor=$1 AND revoked_at IS NULL`,
    [principal],
  )
  // Unused invitations and open codes die with the identity.
  await m.query(
    `update invitation set expires_at=now(),updated_at=now(),version=version+1
 where actor=$1 AND used_at IS NULL AND expires_at>now()`,
    [principal],
  )
  await m.query(
    `update challenge set expires_at=now(),updated_at=now(),version=version+1
 where actor=$1 AND consumed_at IS NULL AND expires_at>now()`,
    [principal],
  )
  // Claimed work goes back to its queue (transition task claimed -> queued on suspension).
  const [tasks] = (await m.query(
    `update task set state='queued',owner=NULL,claimed=NULL,updated_at=now(),version=version+1
 where state='claimed' AND owner IN (select id from staff where actor=$1) returning id`,
    [principal],
  )) as [{ id: string }[], number]
  return { roles: roles.length, sessions: sessions.length, tasks: tasks.length }
}
