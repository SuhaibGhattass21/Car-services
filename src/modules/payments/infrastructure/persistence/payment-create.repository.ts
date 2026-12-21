import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  CreatePaymentOutcome,
  CreatePaymentRefusal,
  PaymentCreatePort,
} from '../../application/ports/payment-create.port'

const stop = (outcome: CreatePaymentRefusal) =>
  new Stop<CreatePaymentOutcome>({ outcome } as CreatePaymentOutcome)
// $1 all, $2 department, $3 assigned, $4 caller's principal.
const REACH = `($1::boolean OR r.creator=$4
 OR exists(select 1 from job c where c.request=r.id AND c.coordinator=(select id from staff where actor=$4))
 OR exists(select 1 from task t
 left join job j on j.id=t.job left join work_order w on w.id=t.work left join job jw on jw.id=w.job
 where r.id IN (t.request,j.request,jw.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`
/** A little slack for clocks that disagree. */
const SKEW_MS = 60_000

export class PaymentCreateRepository implements PaymentCreatePort {
  constructor(private readonly db: DataSource) {}
  create(i: Parameters<PaymentCreatePort['create']>[0]) {
    const scope = 'post_payments',
      v = i.value,
      reach = i.who.customer ? { all: false, department: false, assigned: false } : i.who.reach
    return stopping<CreatePaymentOutcome>(this.db, async (m) => {
      const r = (
        await m.query(
          `select r.id,r.state,r.contact_name from request r where r.id=$5 AND (
 ($6::boolean AND r.owner=(select c.id from customer c join principal p on p.id=c.actor where p.id=$4 AND p.state='active'))
 OR (NOT $6::boolean AND ${REACH}))`,
          [reach.all, reach.department, reach.assigned, i.principal, v.request, i.who.customer],
        )
      )[0]
      if (!r) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (['declined', 'cancelled'].includes(r.state)) throw stop('request_closed')
      if (Date.parse(v.received) > Date.now() + SKEW_MS) throw stop('future_received')
      if (
        v.job &&
        (await m.query(`select 1 from job where id=$1 AND request=$2`, [v.job, r.id])).length === 0
      )
        throw stop('invalid_job')
      if (v.proof) {
        // A customer's receipt is a file they uploaded. Either way it must be clean and used once.
        const ok = await m.query(
          `select a.id from asset a where a.id=$1 AND a.state='clean'
 AND ($3::boolean IS FALSE OR a.owner=$2::uuid)
 AND not exists(select 1 from payment p where p.proof=a.id)`,
          [v.proof, i.principal, i.who.customer],
        )
        if (ok.length !== 1) throw stop('invalid_asset')
      }
      const reviewer = (
        await m.query(
          `select ro.id,ro.department from role ro
 where ro.active AND ro.department IS NOT NULL
 AND exists(select 1 from grant_rule g where g.role=ro.id AND g.active AND g.operation='post_payments_id_verify')
 order by ro.code limit 1`,
        )
      )[0]
      if (!reviewer) throw stop('no_reviewer')
      const receiver = i.who.customer
        ? null
        : ((await m.query(`select id from staff where actor=$1`, [i.principal]))[0]?.id ?? null)
      const id = randomUUID()
      await m.query(
        `insert into payment(id,request,job,method,amount,currency,payer,receiver,transaction_ref,proof,received,state)
 values($1,$2,$3,$4,$5,'EGP',$6,$7,$8,$9,$10,'pending')`,
        [
          id,
          r.id,
          v.job ?? null,
          v.method,
          v.amount,
          v.payer,
          receiver,
          v.transaction_ref ?? null,
          v.proof ?? null,
          v.received,
        ],
      )
      await m.query(
        `insert into task(id,department,role,request,job,kind,target_type,target,state)
 values($1,$2,$3,$4,$5,'payment_review','payment',$6,'queued')`,
        [randomUUID(), reviewer.department, reviewer.id, r.id, v.job ?? null, id],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'payment_create','payment',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.principal,
          id,
          JSON.stringify({ request: r.id, method: v.method, amount: v.amount }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'pending',
        correlation: i.correlation,
        related: [r.id, ...(v.job ? [v.job] : []), ...(v.proof ? [v.proof] : [])],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
