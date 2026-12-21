import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  HandoverSignPort,
  SignHandoverOutcome,
  SignHandoverRefusal,
} from '../../application/ports/handover-sign.port'
import type { SignatureCapacity } from '../../domain/enums/signature-capacity.enum'
import { HANDOVER_REACH, reachArgs } from './handover-reach.repository'

const stop = (outcome: SignHandoverRefusal) =>
  new Stop<SignHandoverOutcome>({ outcome } as SignHandoverOutcome)

export class HandoverSignRepository implements HandoverSignPort {
  constructor(private readonly db: DataSource) {}
  sign(i: Parameters<HandoverSignPort['sign']>[0]) {
    const scope = 'post_handovers_id_sign',
      v = i.value
    return stopping<SignHandoverOutcome>(this.db, async (m) => {
      const h = (
        await m.query(
          `select h.id,h.custody,h.job,h.kind,h.state,h.digest from handover h where h.id=$6 AND ${HANDOVER_REACH} for update of h`,
          [...reachArgs(i.who, i.principal), i.id],
        )
      )[0]
      if (!h) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (h.state !== 'pending') throw stop('not_pending')
      // The signature binds to the content the signer saw, so a changed packet needs a fresh look.
      if (h.digest !== v.digest) throw stop('changed_packet')
      // Who signs is decided by who is logged in. Nobody signs for someone else.
      let capacity: SignatureCapacity
      if (i.kind === 'staff') capacity = 'field'
      else if (i.kind === 'contractor') capacity = 'custodian'
      else {
        const owner = (
          await m.query(
            `select 1 from job j join request r on r.id=j.request
 join customer c on c.id=r.owner where j.id=$1 AND c.actor=$2`,
            [h.job, i.principal],
          )
        )[0]
        if (owner) capacity = 'customer'
        else {
          // A representative signs only the movements the owner authorized.
          const flag = h.kind === 'pickup' ? 'pickup' : h.kind === 'return' ? 'collection' : null
          const rep =
            flag &&
            (
              await m.query(
                `select 1 from representative p join job j on j.request=p.request
 where j.id=$1 AND p.delegate=$2 AND p.revoked_at IS NULL AND p.${flag}`,
                [h.job, i.principal],
              )
            )[0]
          if (!rep) throw stop('not_authorized')
          capacity = 'representative'
        }
      }
      if (
        (
          await m.query(`select 1 from signature where handover=$1 AND signer=$2 AND digest=$3`, [
            h.id,
            i.principal,
            v.digest,
          ])
        ).length > 0
      )
        throw stop('already_signed')
      const proof = await m.query(
        `select a.id from asset a where a.id=$1 AND a.state='clean' AND a.owner=$2
 AND not exists(select 1 from signature s where s.proof=a.id)`,
        [v.proof, i.principal],
      )
      if (proof.length === 0) throw stop('invalid_proof')
      const id = randomUUID()
      await m.query(
        `insert into signature(id,handover,signer,party,capacity,proof,digest,signed_at)
 values($1,$2,$3,$4,$4,$5,$6,now())`,
        [id, h.id, i.principal, capacity, v.proof, v.digest],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,'handover_sign','handover',$3,$4,null,$5,now())`,
        [randomUUID(), i.principal, h.id, JSON.stringify({ signature: id, capacity }), i.correlation],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'signed',
        correlation: i.correlation,
        related: [h.id, h.job],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
