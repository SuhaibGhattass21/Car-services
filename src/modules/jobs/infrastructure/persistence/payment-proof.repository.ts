import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  PaymentProofPort,
  PaymentProofOutcome,
  PaymentProofRefusal,
} from '../../application/ports/payment-proof.port'

const stop = (outcome: PaymentProofRefusal) =>
  new Stop<PaymentProofOutcome>({ outcome } as PaymentProofOutcome)

export class PaymentProofRepository implements PaymentProofPort {
  constructor(private readonly db: DataSource) {}
  submit(i: Parameters<PaymentProofPort['submit']>[0]) {
    const scope = 'post_requests_id_payment_proof'
    return stopping<PaymentProofOutcome>(this.db, async (m) => {
      const r = (
        await m.query(`select id,version,state,contact_name from request where id=$1 for update`, [
          i.request,
        ])
      )[0]
      if (!r) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (r.version !== i.version) throw stop('stale')
      if (r.state !== 'fees') throw stop('wrong_state')
      // Only the deposit of the initial offer the customer accepted can be paid this way.
      const offer = (
        await m.query(
          `select deposit from fee_offer where request=$1 AND purpose='initial' AND state='accepted'
 order by revision desc limit 1`,
          [r.id],
        )
      )[0]
      if (!offer) throw stop('no_offer')
      const deposit = Number(offer.deposit)
      if (deposit < 1) throw stop('no_deposit')
      if (i.value.amount !== deposit) throw stop('amount_mismatch')
      // One proof is under review or accepted at a time. A rejected one may be replaced.
      if (
        (
          await m.query(
            `select 1 from payment where request=$1 AND state IN ('pending','verified') limit 1`,
            [r.id],
          )
        ).length > 0
      )
        throw stop('payment_exists')
      // The receipt file is one this guest uploaded for this request, scanned clean, and not used before.
      const ok = await m.query(
        `select a.id from asset a where a.id=$1 AND a.owner IS NULL AND a.state='clean'
 AND exists(select 1 from attachment t where t.asset=a.id AND t.target_type='request' AND t.target=$2)
 AND not exists(select 1 from payment p where p.proof=a.id)`,
        [i.value.proof, r.id],
      )
      if (ok.length !== 1) throw stop('invalid_asset')
      const reviewer = (
        await m.query(
          `select ro.id,ro.department from role ro
 where ro.active AND ro.department IS NOT NULL
 AND exists(select 1 from grant_rule g where g.role=ro.id AND g.active AND g.operation='post_payments_id_verify')
 order by ro.code limit 1`,
        )
      )[0]
      if (!reviewer) throw stop('no_reviewer')
      const id = randomUUID()
      await m.query(
        `insert into payment(id,request,method,amount,currency,payer,transaction_ref,proof,received,state)
 values($1,$2,'instapay',$3,'EGP',$4,$5,$6,now(),'pending')`,
        [id, r.id, i.value.amount, r.contact_name, i.value.transaction_ref, i.value.proof],
      )
      await m.query(
        `insert into task(id,department,role,request,kind,target_type,target,state)
 values($1,$2,$3,$4,'payment_review','payment',$5,'queued')`,
        [randomUUID(), reviewer.department, reviewer.id, r.id, id],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,NULL,'payment_proof_submit','payment',$2,$3,$4,now())`,
        [randomUUID(), id, JSON.stringify({ request: r.id, amount: i.value.amount }), i.correlation],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'pending',
        correlation: i.correlation,
        related: [r.id, i.value.proof],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
