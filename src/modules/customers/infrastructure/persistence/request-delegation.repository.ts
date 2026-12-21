import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  RequestDelegationOutcome,
  RequestDelegationRefusal,
  RequestDelegationPort,
} from '../../application/ports/request-delegation.port'

const stop = (outcome: RequestDelegationRefusal) =>
  new Stop<RequestDelegationOutcome>({ outcome } as RequestDelegationOutcome)
const SCOPE = 'post_requests_id_delegate'

export class RequestDelegationRepository implements RequestDelegationPort {
  constructor(private readonly db: DataSource) {}
  delegate(i: Parameters<RequestDelegationPort['delegate']>[0]) {
    const v = i.value
    return stopping<RequestDelegationOutcome>(this.db, async (m) => {
      const me = (
        await m.query(
          `select c.id,p.phone from customer c join principal p on p.id=c.actor where c.actor=$1`,
          [i.actor],
        )
      )[0]
      // Someone else's request looks the same as a missing one.
      const req = me
        ? (
            await m.query(
              `select id,version,vehicle,state from request where id=$1 AND owner=$2 for update`,
              [i.request, me.id],
            )
          )[0]
        : null
      if (!req) throw stop('not_found')
      await claimKey<Receipt>(m, SCOPE, i.key, i.requestHash, null)
      if (req.version !== i.version) throw stop('stale')
      if (v.phone === me.phone) throw stop('own_phone')
      // Open requests only, and a job from it must not be finished either.
      const job = (await m.query(`select state from job where request=$1`, [req.id]))[0]
      if (
        !['submitted', 'review', 'fees', 'held', 'confirmed'].includes(req.state) ||
        (job && ['closed', 'terminated'].includes(job.state))
      )
        throw stop('not_open')
      if (
        (
          await m.query(`select 1 from representative where request=$1 AND revoked_at IS NULL`, [req.id])
        )[0]
      )
        throw stop('exists')
      // A prepared authorization for this person and vehicle is used up here, and caps what may be granted.
      const intent = (
        await m.query(
          `select id,pickup,collection from delegation_intent
 where owner=$1 AND vehicle=$2 AND phone=$3 AND request IS NULL AND revoked IS NULL
 ORDER BY created_at LIMIT 1 for update`,
          [me.id, req.vehicle, v.phone],
        )
      )[0]
      if (intent && ((v.pickup && !intent.pickup) || (v.collection && !intent.collection)))
        throw stop('exceeds')
      const delegate = (
        await m.query(`select id from principal where phone=$1 AND kind='customer' AND state='active'`, [
          v.phone,
        ])
      )[0]
      await m.query(
        `insert into representative(id,owner,request,name,phone,delegate,can_request,pickup,collection,authorized_at)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,now())`,
        [
          i.id,
          me.id,
          req.id,
          v.name,
          v.phone,
          delegate?.id ?? null,
          v.can_request,
          v.pickup,
          v.collection,
        ],
      )
      if (intent)
        await m.query(
          `update delegation_intent set request=$2,updated_at=now(),version=version+1 where id=$1`,
          [intent.id, req.id],
        )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'request_delegate','request',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.actor,
          req.id,
          JSON.stringify({
            representative: i.id,
            can_request: v.can_request,
            pickup: v.pickup,
            collection: v.collection,
            prepared: !!intent,
          }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: i.id,
        version: 1,
        state: 'delegated',
        correlation: i.correlation,
        related: [req.id],
      }
      await saveReceipt(m, SCOPE, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
