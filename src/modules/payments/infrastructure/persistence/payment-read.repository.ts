import type { DataSource } from 'typeorm'
import type { PaymentReach, PaymentReadPort } from '../../application/ports/payment-read.port'

const T = (c: string) => `to_char(p.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `p.id,p.version,p.request,p.job,p.method,p.amount,p.currency,p.payer,p.receiver,p.transaction_ref,p.proof,p.verifier,p.rejection,p.state,${T('received')} received,${T('verified')} verified,${T('created_at')} created_at,${T('updated_at')} updated_at`
// $1 all, $2 department, $3 assigned, $4 caller's principal. Reach is that of the payment's request.
const REACH = `($1::boolean OR exists(select 1 from request r where r.id=p.request AND (r.creator=$4
 OR exists(select 1 from job c where c.request=r.id AND c.coordinator=(select id from staff where actor=$4))
 OR exists(select 1 from task k
 left join job j on j.id=k.job left join work_order w on w.id=k.work left join job jw on jw.id=w.job
 where r.id IN (k.request,j.request,jw.request)
 AND (($2::boolean AND k.department=(select department from staff where actor=$4))
  OR ($3::boolean AND k.owner=(select id from staff where actor=$4)))))))`
const args = (r: PaymentReach, self: string) => [r.all, r.department, r.assigned, self]
const shape = (r: Record<string, unknown>) => {
  for (const k of ['job', 'receiver', 'transaction_ref', 'proof', 'verifier', 'verified', 'rejection'])
    if (r[k] === null) delete r[k]
  r.amount = Number(r.amount)
  return r as never
}

export class PaymentReadRepository implements PaymentReadPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<PaymentReadPort['list']>[0],
    f: Parameters<PaymentReadPort['list']>[1],
    self: string,
    x: PaymentReach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from payment p where ${REACH}
 AND ($5::uuid IS NULL OR p.request=$5) AND ($6::uuid IS NULL OR p.job=$6) AND ($7::uuid IS NULL OR p.receiver=$7)
 AND ($8::uuid IS NULL OR p.proof=$8) AND ($9::uuid IS NULL OR p.verifier=$9) AND ($10::text IS NULL OR p.state=$10)
 AND ($11::timestamptz IS NULL OR p.updated_at>$11)
 AND ($12::timestamptz IS NULL OR (p.updated_at,p.id)>($12,$13::uuid))
 ORDER BY p.updated_at,p.id LIMIT $14`,
      [
        ...args(x, self),
        f.request ?? null,
        f.job ?? null,
        f.receiver ?? null,
        f.proof ?? null,
        f.verifier ?? null,
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, x: PaymentReach) {
    const row = (
      await this.db.query(`select ${COLS} from payment p where p.id=$5 AND ${REACH}`, [
        ...args(x, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  async status(id: string, principal: string) {
    const row = (
      await this.db.query(
        `select p.id,p.method,p.amount,p.state,p.rejection,p.version,${T('received')} received
 from payment p join request r on r.id=p.request
 where p.id=$1 AND r.owner=(select c.id from customer c join principal x on x.id=c.actor where x.id=$2 AND x.state='active')`,
        [id, principal],
      )
    )[0]
    if (!row) return null
    if (row.rejection === null) delete row.rejection
    row.amount = Number(row.amount)
    return row
  }
}
