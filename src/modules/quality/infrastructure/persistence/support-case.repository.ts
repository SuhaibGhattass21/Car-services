import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { CaseDone, SupportCasePort } from '../../application/ports/support-case.port'
import { CALLBACK_DAYS } from '../../domain/rules/callback-window.rules'
import type { CustomerCaseView, SupportCase } from '../../domain/rules/support-case.rules'
import { CASE_RULE } from './claim.repository'
import { JOB_RULE, reachArgs } from './qc-reach.repository'

const stop = (outcome: string) => new Stop<CaseDone>({ outcome })
const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `s.id,s.version,s.ref,s.customer,s.job,s.vehicle,s.handover,s.kind,s.summary,s.priority,s.owner,s.resolution,s.state,
 ${T('s.opened')} opened,${T('s.created_at')} created_at,${T('s.updated_at')} updated_at`
const shape = <X>(x: Record<string, unknown>) => {
  for (const k of Object.keys(x)) if (x[k] === null) delete x[k]
  return x as unknown as X
}
/** When the priority period of a job started (verified return handover, or closure without custody); $1 is the job. */
const BEGINS = `(select case when j.custody IS NULL then j.closed_at
 else (select max(h.verified_at) from handover h where h.job=j.id AND h.kind='return' AND h.state='verified') end
 from job j where j.id=$1)`
const withinWindow = async (m: { query: DataSource['query'] }, job: string, at: string | null) =>
  (
    await m.query(
      `select (b.s IS NOT NULL AND coalesce($2::timestamptz,now())>=b.s
 AND coalesce($2::timestamptz,now())<=b.s+make_interval(days=>$3)) w from (select ${BEGINS} s) b`,
      [job, at, CALLBACK_DAYS],
    )
  )[0].w === true

export class SupportCaseRepository implements SupportCasePort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<SupportCasePort['list']>[0],
    f: Parameters<SupportCasePort['list']>[1],
    self: string,
    r: Parameters<SupportCasePort['list']>[3],
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('s.updated_at')} mark from support_case s where ${CASE_RULE}
 AND ($5::uuid IS NULL OR s.customer=$5) AND ($6::uuid IS NULL OR s.job=$6) AND ($7::uuid IS NULL OR s.vehicle=$7)
 AND ($8::uuid IS NULL OR s.handover=$8) AND ($9::uuid IS NULL OR s.owner=$9) AND ($10::text IS NULL OR s.state=$10)
 AND ($11::timestamptz IS NULL OR s.updated_at>$11)
 AND ($12::timestamptz IS NULL OR (s.updated_at,s.id)>($12,$13::uuid))
 ORDER BY s.updated_at,s.id LIMIT $14`,
      [
        ...reachArgs(r, self),
        f.customer ?? null,
        f.job ?? null,
        f.vehicle ?? null,
        f.handover ?? null,
        f.owner ?? null,
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map((x: Record<string, unknown>) => ({
      ...shape<SupportCase>(x),
      mark: x.mark as string,
    }))
  }
  async find(id: string, self: string, r: Parameters<SupportCasePort['find']>[2]) {
    const row = (
      await this.db.query(`select ${COLS} from support_case s where s.id=$5 AND ${CASE_RULE}`, [
        ...reachArgs(r, self),
        id,
      ])
    )[0]
    return row ? shape<SupportCase>(row) : null
  }
  async customerView(id: string, principal: string) {
    const row = (
      await this.db.query(
        `select s.id,s.version,s.ref,s.kind,s.state,${T('s.opened')} opened,
 case when s.state='closed' then (select e.after_data->>'outcome' from audit_event e
   where e.target=s.id AND e.action='support_case_close' ORDER BY e.occurred DESC LIMIT 1) end message
 from support_case s where s.id=$1 AND s.customer=(select id from customer where actor=$2)`,
        [id, principal],
      )
    )[0]
    return row ? shape<CustomerCaseView & { version: number }>(row) : null
  }
  private async audit(
    m: EntityManager,
    i: { principal: string; correlation: string },
    action: string,
    target: string,
    before: unknown,
    after: unknown,
  ) {
    await m.query(
      `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,correlation,occurred)
 values($1,$2,$3,'support_case',$4,$5,$6,$7,now())`,
      [
        randomUUID(),
        i.principal,
        action,
        target,
        JSON.stringify(before),
        JSON.stringify(after),
        i.correlation,
      ],
    )
  }
  create(i: Parameters<SupportCasePort['create']>[0]) {
    const scope = 'post_support_cases',
      v = i.value
    return stopping<CaseDone>(this.db, async (m) => {
      const args = reachArgs(i.reach, i.principal)
      const me = i.customer
        ? (await m.query(`select id from customer where actor=$1`, [i.principal]))[0]
        : undefined
      if (i.customer && !me) throw stop('not_customer')
      // The job a case is about: the customer's own, or one the staff member can reach.
      const jobId =
        v.job ??
        (v.handover
          ? (await m.query('select job from handover where id=$1', [v.handover]))[0]?.job
          : undefined)
      if (v.handover && !jobId) throw stop('not_found')
      let job: { id: string; vehicle: string; cust: string | null } | undefined
      if (jobId) {
        job = (
          await m.query(
            i.customer
              ? `select j.id,j.vehicle,j.owner cust
 from job j join request r on r.id=j.request where j.id=$1 AND j.owner=(select c.id from customer c join principal x on x.id=c.actor where x.id=$2 AND x.state='active')`
              : `select j.id,j.vehicle,j.owner cust
 from job j join request r on r.id=j.request where j.id=$5 AND ${JOB_RULE}`,
            i.customer ? [jobId, i.principal] : [...args, jobId],
          )
        )[0]
        if (!job) throw stop('not_found')
        if (v.job && v.handover) {
          const h = (await m.query('select job from handover where id=$1', [v.handover]))[0]
          if (!h) throw stop('not_found')
          if (h.job !== v.job) throw stop('mismatch')
        }
      }
      let vehicle = job?.vehicle
      if (v.vehicle) {
        if (vehicle && vehicle !== v.vehicle) throw stop('mismatch')
        const ok = i.customer
          ? await m.query(
              `select 1 from ownership where customer=$1 AND vehicle=$2 AND (ends IS NULL OR ends>now())`,
              [me.id, v.vehicle],
            )
          : await m.query('select 1 from vehicle where id=$1', [v.vehicle])
        if (!ok.length) throw stop('not_found')
        vehicle = v.vehicle
      }
      let customer: string | null = me?.id ?? null
      if (!i.customer) {
        if (v.customer) {
          if (!(await m.query('select 1 from customer where id=$1', [v.customer])).length)
            throw stop('not_found')
          if (job?.cust && job.cust !== v.customer) throw stop('mismatch')
          customer = v.customer
        } else customer = job?.cust ?? null
      } else if (job?.cust && job.cust !== me.id) throw stop('not_found')
      if (!job && !vehicle && !customer) throw stop('no_subject')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (
        v.kind === 'deletion' &&
        customer &&
        (
          await m.query(
            `select 1 from support_case where customer=$1 AND kind='deletion' AND state<>'closed'`,
            [customer],
          )
        ).length
      )
        throw stop('pending')
      for (const a of v.evidence)
        if (
          !(
            await m.query(`select 1 from asset where id=$1 AND owner=$2 AND state='clean'`, [
              a,
              i.principal,
            ])
          ).length
        )
          throw stop('bad_asset')
      // A recurrence reported inside the priority period is flagged for review; assessment confirms it.
      const priority = job ? await withinWindow(m, job.id, null) : false
      await m.query(
        `insert into support_case(id,ref,customer,job,vehicle,handover,kind,summary,priority,opened,state)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,now(),'open')`,
        [
          i.id,
          'SC-' + i.id.replace(/-/g, '').slice(0, 12).toUpperCase(),
          customer,
          job?.id ?? null,
          vehicle ?? null,
          v.handover ?? null,
          v.kind,
          v.summary,
          priority,
        ],
      )
      for (const a of v.evidence)
        await m.query(
          `insert into attachment(id,asset,target_type,target,purpose,visibility) values($1,$2,'support_case',$3,'evidence','related')`,
          [randomUUID(), a, i.id],
        )
      await this.audit(m, i, 'support_case_create', i.id, null, {
        kind: v.kind,
        job: job?.id ?? null,
        priority,
        evidence: v.evidence.length,
      })
      const receipt: Receipt = { id: i.id, version: 1, state: 'open', correlation: i.correlation }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  private lock(
    m: EntityManager,
    id: string,
    i: { reach: Parameters<SupportCasePort['find']>[2]; principal: string },
  ) {
    return m
      .query(
        `select s.id,s.version,s.state,s.kind,s.customer,s.job,s.vehicle,s.opened from support_case s
 where s.id=$5 AND ${CASE_RULE} for update of s`,
        [...reachArgs(i.reach, i.principal), id],
      )
      .then(
        (r: Record<string, unknown>[]) =>
          r[0] as
            | {
                id: string
                version: number
                state: string
                kind: string
                customer: string | null
                job: string | null
                vehicle: string | null
                opened: Date
              }
            | undefined,
      )
  }
  assess(i: Parameters<SupportCasePort['assess']>[0]) {
    const scope = 'post_support_cases_id_assess',
      v = i.value
    return stopping<CaseDone>(this.db, async (m) => {
      const c = await this.lock(m, i.id, i)
      if (!c) throw stop('not_found')
      const me = (await m.query(`select id from staff where actor=$1 AND active`, [i.principal]))[0]
      if (!me) throw stop('not_staff')
      const orig = (
        await m.query(`select j.id,j.vehicle from job j where j.id=$5 AND ${JOB_RULE}`, [
          ...reachArgs(i.reach, i.principal),
          v.original_job,
        ])
      )[0]
      if (!orig) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (c.version !== i.version) throw stop('stale')
      if (c.state !== 'open') throw stop('not_open')
      // The original job and the case must concern the same vehicle.
      const caseVehicle =
        c.vehicle ??
        (c.job ? (await m.query('select vehicle from job where id=$1', [c.job]))[0]?.vehicle : null)
      if (caseVehicle && caseVehicle !== orig.vehicle) throw stop('mismatch')
      // Recurrence counts only when reported inside the priority period of the original job.
      const priority = v.recurring ? await withinWindow(m, orig.id, c.opened.toISOString()) : false
      await m.query(
        `update support_case set state='review',owner=$2,priority=$3,job=coalesce(job,$4),vehicle=coalesce(vehicle,$5),
 version=version+1,updated_at=now() where id=$1`,
        [c.id, me.id, priority, orig.id, orig.vehicle],
      )
      await this.audit(
        m,
        i,
        'support_case_assess',
        c.id,
        { state: 'open', job: c.job },
        {
          state: 'review',
          original_job: orig.id,
          recurring: v.recurring,
          priority,
          notes: v.notes,
        },
      )
      const receipt: Receipt = {
        id: c.id,
        version: c.version + 1,
        state: 'review',
        correlation: i.correlation,
        related: [orig.id],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  resolve(i: Parameters<SupportCasePort['resolve']>[0]) {
    const scope = 'post_support_cases_id_resolve'
    return stopping<CaseDone>(this.db, async (m) => {
      const c = await this.lock(m, i.id, i)
      if (!c) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (c.version !== i.version) throw stop('stale')
      if (c.state !== 'review') throw stop('not_review')
      if (c.kind === 'deletion' && c.customer) {
        // Deletion is advisable only when nothing is open, as when access is finally closed.
        const open = (
          await m.query(
            `select
 (exists(select 1 from request where owner=$1 AND state IN ('submitted','review','fees','held','confirmed'))
  OR exists(select 1 from job where owner=$1 AND state NOT IN ('closed','terminated'))
  OR exists(select 1 from support_case where customer=$1 AND kind='dispute' AND state IN ('open','review') AND id<>$2)) work,
 (exists(select 1 from invoice v join job j on j.id=v.job where j.owner=$1 AND v.state='issued')
  OR exists(select 1 from payment y join request r on r.id=y.request where r.owner=$1 AND y.state='pending')) balance`,
            [c.customer, c.id],
          )
        )[0]
        if (open.work) throw stop('open_work')
        if (open.balance) throw stop('open_balance')
      }
      if (c.kind === 'ownership') {
        const ok =
          c.customer && c.vehicle
            ? await m.query(
                `select 1 from ownership where customer=$1 AND vehicle=$2 AND verified_by IS NOT NULL AND (ends IS NULL OR ends>now())`,
                [c.customer, c.vehicle],
              )
            : []
        if (!ok.length) throw stop('ownership_unverified')
      }
      if (c.kind === 'dispute') {
        if (!c.job) throw stop('no_job')
        const pending = await m.query(
          `select 1 from adjustment a where a.state IN ('requested','approved','paid') AND
 (a.invoice in (select id from invoice where job=$1) OR a.payment in (select id from payment where job=$1)) limit 1`,
          [c.job],
        )
        if (pending.length) throw stop('open_adjustment')
      }
      await m.query(
        `update support_case set state='resolved',resolution=$2,version=version+1,updated_at=now() where id=$1`,
        [c.id, i.resolution],
      )
      await this.audit(m, i, 'support_case_resolve', c.id, { state: 'review' }, { state: 'resolved' })
      const receipt: Receipt = {
        id: c.id,
        version: c.version + 1,
        state: 'resolved',
        correlation: i.correlation,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  close(i: Parameters<SupportCasePort['close']>[0]) {
    const scope = 'post_support_cases_id_close'
    return stopping<CaseDone>(this.db, async (m) => {
      const c = await this.lock(m, i.id, i)
      if (!c) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (c.version !== i.version) throw stop('stale')
      if (c.state !== 'resolved') throw stop('not_resolved')
      // The outcome must have been communicated: an outbound contact with the customer since the case opened.
      const talked = await m.query(
        `select 1 from interaction where direction='outbound' AND occurred>=$3
 AND (($1::uuid IS NOT NULL AND customer=$1) OR ($2::uuid IS NOT NULL AND job=$2)) limit 1`,
        [c.customer, c.job, c.opened],
      )
      if (!talked.length) throw stop('no_communication')
      await m.query(
        `update support_case set state='closed',version=version+1,updated_at=now() where id=$1`,
        [c.id],
      )
      await this.audit(
        m,
        i,
        'support_case_close',
        c.id,
        { state: 'resolved' },
        { state: 'closed', outcome: i.outcome },
      )
      const receipt: Receipt = {
        id: c.id,
        version: c.version + 1,
        state: 'closed',
        correlation: i.correlation,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
