import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  WorkActionCommon,
  WorkOrderActionPort,
} from '../../application/ports/work-order-action.port'
import { WORK_FLOW } from '../../domain/rules/work-order-action.rules'
import { JOB_RULE, reachArgs } from './diagnosis-reach.repository'

type Out = Awaited<ReturnType<WorkOrderActionPort['assign']>>
const stop = (outcome: string) => new Stop<Out>({ outcome } as Out)
type Common = WorkActionCommon
type Locked = { id: string; version: number; state: string; job: string; workshop: string | null }

/** Booked reservations of a work order end with it: unused ones are cancelled, begun ones are released. */
const FREE = (
  extra = '',
) => `with f as (update reservation set state=case when starts<=now() then 'released' else 'cancelled' end,
 version=version+1,updated_at=now() where work=$1 AND state='booked'${extra} returning id) select count(*)::int n from f`
const AUDIT = `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,reason,correlation,occurred)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,now())`

export class WorkOrderActionRepository implements WorkOrderActionPort {
  constructor(private readonly db: DataSource) {}
  private async lock(m: EntityManager, i: Common) {
    return (
      await m.query(
        `select w.id,w.version,w.state,w.job,w.workshop from work_order w where w.id=$5
 AND exists(select 1 from job j where j.id=w.job AND ${JOB_RULE}) for update of w`,
        [...reachArgs(i.reach, i.principal), i.id],
      )
    )[0] as Locked | undefined
  }
  private async staffOf(m: EntityManager, principal: string) {
    return (await m.query(`select id from staff where actor=$1`, [principal]))[0]?.id as
      string | undefined
  }
  /** Evidence is a clean file the caller uploaded that nothing else uses yet. */
  private async evidenceOk(m: EntityManager, ids: string[], principal: string) {
    if (ids.length === 0) return true
    const ok = await m.query(
      `select a.id from asset a where a.id=any($1) AND a.state='clean' AND a.owner=$2
 AND not exists(select 1 from attachment t where t.asset=a.id)`,
      [ids, principal],
    )
    return ok.length === ids.length
  }
  private attach(m: EntityManager, ids: string[], type: string, target: string, purpose: string) {
    return Promise.all(
      ids.map((asset) =>
        m.query(
          `insert into attachment(id,asset,target_type,target,purpose,visibility) values($1,$2,$3,$4,$5,'operations')`,
          [randomUUID(), asset, type, target, purpose],
        ),
      ),
    )
  }
  assign(
    i: Parameters<WorkOrderActionPort['assign']>[0] & { value: { workshop: string; reason?: string } },
  ) {
    const scope = 'post_work_orders_id_assign',
      v = i.value
    return stopping<Out>(this.db, async (m) => {
      const w = await this.lock(m, i)
      if (!w) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (w.version !== i.version) throw stop('stale')
      if (['completed', 'cancelled'].includes(w.state)) throw stop('work_closed')
      if (
        (
          await m.query(`select 1 from provider where id=$1 AND kind='workshop' AND active`, [
            v.workshop,
          ])
        ).length === 0
      )
        throw stop('invalid_workshop')
      if (w.workshop === v.workshop) throw stop('same_workshop')
      await m.query(`update work_order set workshop=$2,version=version+1,updated_at=now() where id=$1`, [
        w.id,
        v.workshop,
      ])
      // Bookings made at the previous workshop no longer apply.
      const freed = (
        await m.query(FREE(' AND resource in (select id from resource where workshop<>$2)'), [
          w.id,
          v.workshop,
        ])
      )[0].n as number
      await m.query(AUDIT, [
        randomUUID(),
        i.principal,
        'work_order_assign',
        'work_order',
        w.id,
        JSON.stringify({ workshop: w.workshop }),
        JSON.stringify({ workshop: v.workshop, reservations_freed: freed }),
        v.reason ?? null,
        i.correlation,
      ])
      const receipt: Receipt = {
        id: w.id,
        version: w.version + 1,
        state: w.state,
        correlation: i.correlation,
        related: [w.job, v.workshop],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  feedback(i: Parameters<WorkOrderActionPort['feedback']>[0]) {
    const scope = 'post_work_orders_id_feedback',
      v = i.value
    return stopping<Out>(this.db, async (m) => {
      const author = await this.staffOf(m, i.principal)
      if (!author) throw stop('not_staff')
      const w = await this.lock(m, i)
      if (!w) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (w.version !== i.version) throw stop('stale')
      if (
        (
          await m.query(`select 1 from provider where id=$1 AND kind='workshop' AND active`, [
            v.workshop,
          ])
        ).length === 0
      )
        throw stop('invalid_workshop')
      if (w.workshop !== v.workshop) throw stop('workshop_mismatch')
      if (!(await this.evidenceOk(m, v.evidence ?? [], i.principal))) throw stop('invalid_evidence')
      const id = randomUUID()
      await m.query(
        `insert into internal_feedback(id,work,workshop,author,findings,recommendations,recorded)
 values($1,$2,$3,$4,$5,$6,now())`,
        [id, w.id, v.workshop, author, v.findings, v.recommendations ?? null],
      )
      await this.attach(m, v.evidence ?? [], 'internal_feedback', id, 'feedback_evidence')
      await m.query(AUDIT, [
        randomUUID(),
        i.principal,
        'work_order_feedback',
        'internal_feedback',
        id,
        null,
        JSON.stringify({ work: w.id, evidence: v.evidence?.length ?? 0 }),
        null,
        i.correlation,
      ])
      // Feedback is a restricted note: it does not move the work order, so its version stays.
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'recorded',
        correlation: i.correlation,
        related: [w.id],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  transition(i: Parameters<WorkOrderActionPort['transition']>[0]) {
    const scope = 'post_work_orders_id_transition',
      v = i.value,
      flow = WORK_FLOW[v.event]
    return stopping<Out>(this.db, async (m) => {
      const w = await this.lock(m, i)
      if (!w) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (w.version !== i.version) throw stop('stale')
      if (!flow.from.includes(w.state)) throw stop('invalid_transition')
      const job = (await m.query(`select state,request from job where id=$1`, [w.job]))[0]
      if (v.event !== 'cancel') {
        if (!['confirmed', 'active'].includes(job.state)) throw stop('job_not_open')
        const holds = await m.query(
          `select 1 from job_hold where cleared IS NULL AND (job=$1 OR work=$2) limit 1`,
          [w.job, w.id],
        )
        if (holds.length > 0) throw stop('on_hold')
      }
      if (v.event === 'authorize') {
        const scoped = await m.query(
          `select 1 from quote_line l join quotation q on q.id=l.quote
 where l.work=$1 AND q.state='accepted' limit 1`,
          [w.id],
        )
        if (scoped.length === 0) throw stop('scope_not_accepted')
      }
      if (v.event === 'start' && !w.workshop) throw stop('no_workshop')
      let task: string | null = null
      if (v.event === 'complete') {
        const last = (
          await m.query(
            `select result from repair_log where work=$1 order by completed desc,id limit 1`,
            [w.id],
          )
        )[0]
        if (!last || last.result === 'fail') throw stop('tests_not_passed')
        const reviewer = (
          await m.query(
            `select ro.id,ro.department from role ro
 where ro.active AND ro.department IS NOT NULL
 AND exists(select 1 from grant_rule g where g.role=ro.id AND g.active AND g.operation='post_work_orders_id_qc')
 order by ro.code limit 1`,
          )
        )[0]
        if (!reviewer) throw stop('no_reviewer')
        task = randomUUID()
        await m.query(
          `insert into task(id,department,role,request,job,work,kind,target_type,target,state)
 values($1,$2,$3,$4,$5,$6,'qc_review','work_order',$6,'queued')`,
          [task, reviewer.department, reviewer.id, job.request, w.job, w.id],
        )
      }
      if (!(await this.evidenceOk(m, v.evidence ?? [], i.principal))) throw stop('invalid_evidence')
      await m.query(`update work_order set state=$2,version=version+1,updated_at=now() where id=$1`, [
        w.id,
        flow.to,
      ])
      await this.attach(m, v.evidence ?? [], 'work_order', w.id, 'work_' + v.event)
      let freed = 0
      if (v.event === 'complete' || v.event === 'cancel')
        freed = (await m.query(FREE(), [w.id]))[0].n as number
      await m.query(AUDIT, [
        randomUUID(),
        i.principal,
        'work_order_' + v.event,
        'work_order',
        w.id,
        JSON.stringify({ state: w.state }),
        JSON.stringify({
          state: flow.to,
          task,
          reservations_freed: freed,
          evidence: v.evidence?.length ?? 0,
        }),
        v.reason ?? null,
        i.correlation,
      ])
      const receipt: Receipt = {
        id: w.id,
        version: w.version + 1,
        state: flow.to,
        correlation: i.correlation,
        related: [w.job, ...(task ? [task] : [])],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
