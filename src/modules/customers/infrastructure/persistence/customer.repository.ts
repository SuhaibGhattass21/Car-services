import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { endAccess } from '../../../identity/infrastructure/persistence/end-access.repository'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  CustomerOutcome,
  CustomerReach,
  CustomerRefusal,
  CustomerPort,
} from '../../application/ports/customer.port'
import { PROOF_MINUTES } from '../../domain/rules/customer.rules'

const stop = (outcome: CustomerRefusal) => new Stop<CustomerOutcome>({ outcome } as CustomerOutcome)
const T = (c: string) => `to_char(c.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `c.id,c.version,c.actor,c.full_name,c.source,${T('registered_at')} registered_at,${T('created_at')} created_at,${T('updated_at')} updated_at`
// $1 all, $2 department, $3 assigned, $4 caller's principal. Reached through tasks on the customer's requests, jobs or work.
const REACH = `($1::boolean OR exists(select 1 from task t
 left join request r on r.id=t.request left join job j on j.id=t.job
 left join work_order w on w.id=t.work left join job jw on jw.id=w.job
 where (r.owner=c.id OR j.owner=c.id OR jw.owner=c.id)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`
const args = (r: CustomerReach, self: string) => [r.all, r.department, r.assigned, self]

export class CustomerRepository implements CustomerPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<CustomerPort['list']>[0],
    f: Parameters<CustomerPort['list']>[1],
    self: string,
    x: CustomerReach,
  ) {
    return this.db.query(
      `select ${COLS},${T('updated_at')} mark from customer c where ${REACH}
 AND ($5::uuid IS NULL OR c.actor=$5)
 AND ($6::timestamptz IS NULL OR c.updated_at>$6)
 AND ($7::timestamptz IS NULL OR (c.updated_at,c.id)>($7,$8::uuid))
 ORDER BY c.updated_at,c.id LIMIT $9`,
      [
        ...args(x, self),
        f.actor ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
  }
  async find(id: string, self: string, x: CustomerReach) {
    return (
      (
        await this.db.query(`select ${COLS} from customer c where c.id=$5 AND ${REACH}`, [
          ...args(x, self),
          id,
        ])
      )[0] ?? null
    )
  }
  contact(id: string, self: string, x: CustomerReach, correlation: string) {
    // Reading a phone number or email leaves a trace, so the read and its log commit together.
    return this.db.transaction(async (m) => {
      const row = (
        await m.query(
          `select c.id,c.full_name,p.phone,p.email from customer c join principal p on p.id=c.actor
 where c.id=$5 AND ${REACH}`,
          [...args(x, self), id],
        )
      )[0]
      if (!row) return null
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,correlation,occurred)
 values($1,$2,'customer_contact_read','customer',$3,$4,now())`,
        [randomUUID(), self, id, correlation],
      )
      for (const k of ['phone', 'email']) if (row[k] === null) delete row[k]
      return row
    })
  }
  link(i: Parameters<CustomerPort['link']>[0]) {
    const scope = 'post_customers',
      v = i.value
    return stopping<CustomerOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      // The proof is a code the customer finished themselves: used, recent, and for this very number.
      const ch = (
        await m.query(
          `select id from challenge where id=$1 AND phone=$2 AND purpose IN ('login','register')
 AND consumed_at IS NOT NULL AND consumed_at>now()-($3::int*interval '1 minute')`,
          [v.challenge_id, v.phone, PROOF_MINUTES],
        )
      )[0]
      if (!ch) throw stop('proof')
      const owner = (
        await m.query(
          `select p.id,p.state,p.email,c.id customer,c.version from principal p
 join customer c on c.actor=p.id where p.phone=$1 AND p.kind='customer' for update of c`,
          [v.phone],
        )
      )[0]
      if (!owner) throw stop('proof')
      if (owner.state !== 'active') throw stop('inactive')
      let version = owner.version
      // An email Customer Service was given fills a gap. It never replaces what the customer has set.
      if (v.email && !owner.email) {
        await m.query(`update principal set email=$2,updated_at=now(),version=version+1 where id=$1`, [
          owner.id,
          v.email,
        ])
        const [upd] = (await m.query(
          `update customer set updated_at=now(),version=version+1 where id=$1 returning version`,
          [owner.customer],
        )) as [{ version: number }[], number]
        version = upd[0].version
      }
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'customer_link','customer',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.actor,
          owner.customer,
          JSON.stringify({ challenge: v.challenge_id, email_set: !!(v.email && !owner.email) }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: owner.customer,
        version,
        state: 'linked',
        correlation: i.correlation,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  deactivate(i: Parameters<CustomerPort['deactivate']>[0]) {
    const scope = 'post_customers_id_deactivate'
    return stopping<CustomerOutcome>(this.db, async (m) => {
      const row = (
        await m.query(
          `select c.version,c.actor,p.state from customer c join principal p on p.id=c.actor
 where c.id=$1 for update of c,p`,
          [i.id],
        )
      )[0]
      if (!row) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (row.version !== i.version) throw stop('stale')
      if (row.state === 'closed') throw stop('inactive')
      const review = await m.query(
        `select 1 from support_case where id=$1 AND kind='deletion' AND customer=$2 AND state='resolved'`,
        [i.value.case_id, i.id],
      )
      if (!review[0]) throw stop('bad_case')
      const open = (
        await m.query(
          `select
 (exists(select 1 from request where owner=$1 AND state IN ('submitted','review','fees','held','confirmed'))
  OR exists(select 1 from job where owner=$1 AND state NOT IN ('closed','terminated'))
  OR exists(select 1 from support_case where customer=$1 AND kind='dispute' AND state IN ('open','review'))) work,
 (exists(select 1 from invoice v join job j on j.id=v.job where j.owner=$1 AND v.state='issued')
  OR exists(select 1 from payment y join request r on r.id=y.request where r.owner=$1 AND y.state='pending')) balance`,
          [i.id],
        )
      )[0]
      if (open.work) throw stop('open_jobs')
      if (open.balance) throw stop('open_balance')
      // Access ends. The profile, vehicles, jobs and money records stay as protected history.
      await m.query(
        `update principal set state='closed',updated_at=now(),version=version+1 where id=$1`,
        [row.actor],
      )
      const ended = await endAccess(m, row.actor)
      const [upd] = (await m.query(
        `update customer set updated_at=now(),version=version+1 where id=$1 returning version`,
        [i.id],
      )) as [{ version: number }[], number]
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,correlation,occurred)
 values($1,$2,'customer_deactivate','customer',$3,$4,$5,$6,now())`,
        [
          randomUUID(),
          i.actor,
          i.id,
          JSON.stringify({ state: row.state }),
          JSON.stringify({ state: 'closed', case: i.value.case_id, sessions: ended.sessions }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: i.id,
        version: upd[0].version,
        state: 'deactivated',
        correlation: i.correlation,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
