import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type {
  BoundChallengePort,
  BoundOutcome,
  Issued,
} from '../../application/ports/issue-challenge.port'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'

const stop = (outcome: Exclude<BoundOutcome['outcome'], 'issued' | 'replay'>) =>
  new Stop<BoundOutcome>({ outcome } as BoundOutcome)

export class BoundChallengeRepository implements BoundChallengePort {
  constructor(private readonly db: DataSource) {}
  issue(i: Parameters<BoundChallengePort['issue']>[0]) {
    const { binding: b } = i
    return stopping<BoundOutcome>(this.db, async (m) => {
      // The saved outcome is filled in once the challenge exists. A replay returns the same challenge id.
      try {
        await claimKey<Issued>(m, 'post_auth_challenges', i.key, i.requestHash, null)
      } catch (e) {
        if (e instanceof Stop) {
          const r = e.result as { outcome: string; receipt?: Issued }
          if (r.outcome === 'replay')
            throw new Stop<BoundOutcome>({ outcome: 'replay', result: r.receipt as Issued })
          throw stop('conflict')
        }
        throw e
      }
      let customer: string | undefined,
        actor: string | null = null
      if (b.principal) {
        const me = (
          await m.query(
            `select p.phone,c.id customer from principal p join customer c ON c.actor=p.id
 where p.id=$1 AND p.kind='customer' AND p.state='active'`,
            [b.principal],
          )
        )[0]
        if (!me) throw stop('not_found')
        // Codes go only to the caller's own verified phone.
        if (me.phone !== b.phone) throw stop('phone_mismatch')
        customer = me.customer
        actor = b.principal
      }
      let digest: string | null = null
      if (b.purpose === 'quote') {
        const q = (
          await m.query(
            `select q.revision,q.state,q.expires>now() live,q.digest,j.owner from quotation q join job j ON j.id=q.job where q.id=$1`,
            [b.target],
          )
        )[0]
        // Someone else's quotation looks the same as a missing one.
        if (!q || q.owner !== customer) throw stop('not_found')
        if (q.revision !== b.revision) throw stop('stale')
        if (q.state !== 'published' || !q.live || !q.digest) throw stop('not_actionable')
        digest = q.digest
      } else if (b.purpose === 'dispatch') {
        const f = (
          await m.query(
            `select f.revision,f.state,f.purpose,r.id request,r.owner,r.guest_phone,r.verified_at IS NOT NULL verified
 from fee_offer f join request r ON r.id=f.request where f.id=$1`,
            [b.target],
          )
        )[0]
        const mine = f && (customer ? f.owner === customer : f.request === b.request)
        if (!mine) throw stop('not_found')
        if (f.revision !== b.revision) throw stop('stale')
        if (f.state !== 'published') throw stop('not_actionable')
        if (!customer) {
          // A guest may only confirm the initial offer, on the phone that was verified for the request.
          if (f.purpose !== 'initial') throw stop('needs_account')
          if (!f.verified) throw stop('not_actionable')
          if (f.guest_phone !== b.phone) throw stop('phone_mismatch')
        }
      }
      // A new code replaces earlier open ones for the same phone, purpose and target.
      await m.query(
        `update challenge set expires_at=now(),updated_at=now(),version=version+1
 where phone=$1 AND purpose=$2 AND target IS NOT DISTINCT FROM $3::uuid AND consumed_at IS NULL AND expires_at>now()`,
        [b.phone, b.purpose, b.target ?? null],
      )
      await m.query(
        `insert into challenge(id,actor,phone,purpose,target,revision,digest,code_hash,expires_at,attempts)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,0)`,
        [
          i.id,
          actor,
          b.phone,
          b.purpose,
          b.target ?? null,
          b.revision ?? null,
          digest,
          i.digest,
          i.expires,
        ],
      )
      // Sent before commit, so a failed send leaves nothing behind and keeps the key.
      await i.deliver(b.phone)
      const result: Issued = { challenge_id: i.id, expires_at: i.expires.toISOString() }
      await saveReceipt(m, 'post_auth_challenges', i.key, result)
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'challenge_issue','challenge',$3,$4,$5,now())`,
        [
          randomUUID(),
          actor,
          i.id,
          JSON.stringify({ purpose: b.purpose, target: b.target ?? null, revision: b.revision ?? null }),
          i.correlation,
        ],
      )
      return { outcome: 'issued', result }
    })
  }
}
