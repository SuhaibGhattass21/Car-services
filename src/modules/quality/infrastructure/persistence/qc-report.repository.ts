import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { QcReportPort, ReportDone, RouteDone } from '../../application/ports/qc-report.port'
import { decisionAllowed, type QcReportRecord, type Routed } from '../../domain/rules/qc-report.rules'
import { JOB_RULE, reachArgs } from './qc-reach.repository'

const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const REACH = `exists(select 1 from work_order w join job j on j.id=w.job where w.id=q.work AND ${JOB_RULE})`
const COLS = `q.id,q.version,q.work,q.form,q.method,q.reviewer,q.findings,q.critical,q.result,
 ${T('q.created_at')} created_at,${T('q.updated_at')} updated_at,${T('q.decided')} decided`
const shape = (x: Record<string, unknown>) => {
  for (const k of Object.keys(x)) if (x[k] === null) delete x[k]
  return x as unknown as QcReportRecord
}
const AUDIT = `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,correlation,occurred)
 values($1,$2,$3,'qc_report',$4,$5,$6,$7,now())`
type Locked = {
  id: string
  version: number
  result: string
  critical: boolean
  work: string
  findings: string
}

export class QcReportRepository implements QcReportPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<QcReportPort['list']>[0],
    f: Parameters<QcReportPort['list']>[1],
    self: string,
    r: Parameters<QcReportPort['list']>[3],
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('q.updated_at')} mark from qc_report q where ${REACH}
 AND ($5::uuid IS NULL OR q.work=$5) AND ($6::uuid IS NULL OR q.form=$6) AND ($7::uuid IS NULL OR q.reviewer=$7)
 AND ($8::timestamptz IS NULL OR q.updated_at>$8)
 AND ($9::timestamptz IS NULL OR (q.updated_at,q.id)>($9,$10::uuid))
 ORDER BY q.updated_at,q.id LIMIT $11`,
      [
        ...reachArgs(r, self),
        f.work ?? null,
        f.form ?? null,
        f.reviewer ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map((x: Record<string, unknown>) => ({ ...shape(x), mark: x.mark as string }))
  }
  async find(id: string, self: string, r: Parameters<QcReportPort['find']>[2]) {
    const row = (
      await this.db.query(`select ${COLS} from qc_report q where q.id=$5 AND ${REACH}`, [
        ...reachArgs(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  private async lock(
    m: EntityManager,
    id: string,
    i: { reach: Parameters<typeof reachArgs>[0]; principal: string },
  ) {
    return (
      await m.query(
        `select q.id,q.version,q.result,q.critical,q.work,q.findings from qc_report q where q.id=$5 AND ${REACH} for update of q`,
        [...reachArgs(i.reach, i.principal), id],
      )
    )[0] as Locked | undefined
  }
  /** One corrective work order and one Operations task per failed report, whatever the number of calls. */
  private async routeFailure(m: EntityManager, r: Locked, principal: string, correlation: string) {
    const existing = (await m.query(`select id from work_order where failed_qc=$1`, [r.id]))[0]
    let work = existing?.id as string | undefined
    const w = (
      await m.query(
        `select w.id,w.job,w.item,w.workshop,j.state,j.request from work_order w join job j on j.id=w.job where w.id=$1`,
        [r.work],
      )
    )[0]
    if (!work) {
      if (['closed', 'terminated'].includes(w.state))
        throw new Stop<ReportDone>({ outcome: 'job_not_open' })
      const assignee = (
        await m.query(
          `select ro.id,ro.department from role ro
 where ro.active AND ro.department IS NOT NULL
 AND exists(select 1 from grant_rule g where g.role=ro.id AND g.active AND g.operation='post_work_orders_id_assign')
 order by ro.code limit 1`,
        )
      )[0]
      if (!assignee) throw new Stop<ReportDone>({ outcome: 'no_assignee' })
      work = randomUUID()
      await m.query(
        `insert into work_order(id,ref,job,item,workshop,correction_of,failed_qc,scope,state)
 values($1,$2,$3,$4,$5,$6,$7,$8,'pending')`,
        [
          work,
          'WO-' + work.replace(/-/g, '').slice(0, 12).toUpperCase(),
          w.job,
          w.item,
          w.workshop,
          w.id,
          r.id,
          'Corrective work after failed inspection: ' + r.findings,
        ],
      )
      await m.query(
        `insert into task(id,department,role,request,job,work,kind,target_type,target,state)
 values($1,$2,$3,$4,$5,$6,'corrective_work','work_order',$6,'queued')`,
        [randomUUID(), assignee.department, assignee.id, w.request, w.job, work],
      )
      await m.query(AUDIT, [
        randomUUID(),
        principal,
        'qc_route',
        r.id,
        null,
        JSON.stringify({ corrective_work: work }),
        correlation,
      ])
    }
    const task = (
      await m.query(
        `select id from task where kind='corrective_work' AND target_type='work_order' AND target=$1 order by created_at limit 1`,
        [work],
      )
    )[0]
    return { corrective_work: work, task: task?.id as string }
  }
  decide(i: Parameters<QcReportPort['decide']>[0]) {
    const scope = 'post_qc_reports_id_decide',
      v = i.value
    return stopping<ReportDone>(this.db, async (m) => {
      const r = await this.lock(m, i.id, i)
      if (!r) throw new Stop<ReportDone>({ outcome: 'not_found' })
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (r.version !== i.version) throw new Stop<ReportDone>({ outcome: 'stale' })
      if ((await m.query(`select 1 from work_order where failed_qc=$1`, [r.id])).length > 0)
        throw new Stop<ReportDone>({ outcome: 'already_routed' })
      const items = await m.query(`select result,critical from qc_item where report=$1`, [r.id])
      const refused = decisionAllowed(v.result, items)
      if (refused) throw new Stop<ReportDone>({ outcome: refused })
      await m.query(
        `update qc_report set result=$2,decided=now(),version=version+1,updated_at=now() where id=$1`,
        [r.id, v.result],
      )
      let related = [r.work]
      if (v.result === 'fail') {
        const routed = await this.routeFailure(m, r, i.principal, i.correlation)
        related = [r.work, routed.corrective_work, routed.task]
      }
      await m.query(AUDIT, [
        randomUUID(),
        i.principal,
        'qc_decide',
        r.id,
        JSON.stringify({ result: r.result }),
        JSON.stringify({ result: v.result }),
        i.correlation,
      ])
      const receipt: Receipt = {
        id: r.id,
        version: r.version + 1,
        state: v.result,
        correlation: i.correlation,
        related,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  disclose(i: Parameters<QcReportPort['disclose']>[0]) {
    const scope = 'post_qc_reports_id_disclose',
      v = i.value
    return stopping<ReportDone>(this.db, async (m) => {
      const r = await this.lock(m, i.id, i)
      if (!r) throw new Stop<ReportDone>({ outcome: 'not_found' })
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (r.critical || r.result !== 'conditional')
        throw new Stop<ReportDone>({ outcome: 'not_disclosable' })
      if ((await m.query(`select 1 from release_exception where report=$1`, [r.id])).length > 0)
        throw new Stop<ReportDone>({ outcome: 'exception_exists' })
      const owner = (
        await m.query(`select j.owner from work_order w join job j on j.id=w.job where w.id=$1`, [
          r.work,
        ])
      )[0]?.owner as string | null
      if (!owner) throw new Stop<ReportDone>({ outcome: 'no_owner' })
      const id = randomUUID()
      await m.query(
        `insert into release_exception(id,report,findings,owner,state) values($1,$2,$3,$4,'pending')`,
        [id, r.id, v.findings, owner],
      )
      await m.query(AUDIT, [
        randomUUID(),
        i.principal,
        'qc_disclose',
        r.id,
        null,
        JSON.stringify({ exception: id }),
        i.correlation,
      ])
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'pending',
        correlation: i.correlation,
        related: [r.id, r.work],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  route(i: Parameters<QcReportPort['route']>[0]) {
    const scope = 'post_qc_reports_id_route'
    return stopping<RouteDone>(this.db, async (m) => {
      const r = await this.lock(m, i.id, i)
      if (!r) throw new Stop<RouteDone>({ outcome: 'not_found' })
      await claimKey<Routed>(m, scope, i.key, i.requestHash, null)
      if (r.result !== 'fail') throw new Stop<RouteDone>({ outcome: 'not_failed' })
      let routed: Routed
      try {
        routed = await this.routeFailure(m, r, i.principal, i.correlation)
      } catch (e) {
        if (e instanceof Stop) throw new Stop<RouteDone>(e.result as { outcome: string })
        throw e
      }
      await saveReceipt(m, scope, i.key, routed)
      return { outcome: 'done', receipt: routed }
    })
  }
}
