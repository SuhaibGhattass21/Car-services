import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  CreateReportRefusal,
  FieldReportPort,
  ReportOutcome,
  TowDecisionRefusal,
} from '../../application/ports/field-report.port'
import { FIELD_WORK_STATES } from '../../domain/rules/field.rules'

const T = (c: string) => `to_char(f.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `f.id,f.version,f.dispatch,f.work,f.author,f.symptoms,f.findings,f.recommendation,f.risks,f.tests,
 f.estimate::float8 estimate,${T('completed')} completed,${T('created_at')} created_at,${T('updated_at')} updated_at`
// $1: sees everything; $2: the caller's principal. Otherwise the caller must be on the dispatch's crew.
const CREW = `($1::boolean OR (select id from staff where actor=$2) IN
 (select d.engineer from dispatch d where d.id=f.dispatch union all select d.technician from dispatch d where d.id=f.dispatch
  union all select d.driver from dispatch d where d.id=f.dispatch))`
/** A little slack for clocks that disagree. */
const SKEW_MS = 60_000
const stopC = (outcome: CreateReportRefusal) =>
  new Stop<ReportOutcome<CreateReportRefusal>>({ outcome } as ReportOutcome<CreateReportRefusal>)
const stopT = (outcome: TowDecisionRefusal) =>
  new Stop<ReportOutcome<TowDecisionRefusal>>({ outcome } as ReportOutcome<TowDecisionRefusal>)
const shape = (r: Record<string, unknown>) => {
  for (const k of ['risks', 'tests', 'estimate', 'completed']) if (r[k] === null) delete r[k]
  return r as never
}

export class FieldReportRepository implements FieldReportPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<FieldReportPort['list']>[0],
    f: Parameters<FieldReportPort['list']>[1],
    self: string,
    all: boolean,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from field_report f where ${CREW}
 AND ($3::uuid IS NULL OR f.dispatch=$3) AND ($4::uuid IS NULL OR f.work=$4) AND ($5::uuid IS NULL OR f.author=$5)
 AND ($6::timestamptz IS NULL OR f.updated_at>$6)
 AND ($7::timestamptz IS NULL OR (f.updated_at,f.id)>($7,$8::uuid))
 ORDER BY f.updated_at,f.id LIMIT $9`,
      [
        all,
        self,
        f.dispatch ?? null,
        f.work ?? null,
        f.author ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, all: boolean) {
    const row = (
      await this.db.query(`select ${COLS} from field_report f where f.id=$3 AND ${CREW}`, [
        all,
        self,
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  create(i: Parameters<FieldReportPort['create']>[0]) {
    const scope = 'post_field_reports',
      v = i.value
    return stopping<ReportOutcome<CreateReportRefusal>>(this.db, async (m) => {
      const me = (await m.query(`select id from staff where actor=$1`, [i.principal]))[0]
      const d = (
        await m.query(
          `select d.id,d.job,d.state,d.engineer,d.technician,d.driver from dispatch d where d.id=$1 for update of d`,
          [v.dispatch],
        )
      )[0]
      const onCrew = me && d && [d.engineer, d.technician, d.driver].includes(me.id)
      if (!d || (!onCrew && !i.all)) throw stopC('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      // Only an engineer or technician inspects; a driver on the crew does not.
      if (!me || ![d.engineer, d.technician].includes(me.id)) throw stopC('not_inspector')
      if (!['accepted', 'arrived'].includes(d.state)) throw stopC('dispatch_not_active')
      const w = (
        await m.query(`select 1 from work_order where id=$1 AND job=$2 AND state=any($3)`, [
          v.work,
          d.job,
          FIELD_WORK_STATES,
        ])
      )[0]
      if (!w) throw stopC('invalid_work')
      if (v.completed && Date.parse(v.completed) > Date.now() + SKEW_MS) throw stopC('invalid_completed')
      const id = randomUUID()
      await m.query(
        `insert into field_report(id,dispatch,work,author,symptoms,findings,recommendation,risks,estimate,tests,completed)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          id,
          v.dispatch,
          v.work,
          me.id,
          v.symptoms,
          v.findings,
          v.recommendation,
          v.risks ?? null,
          v.estimate ?? null,
          v.tests ?? null,
          v.completed ?? null,
        ],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,'field_report_create','field_report',$3,$4,null,$5,now())`,
        [
          randomUUID(),
          i.principal,
          id,
          JSON.stringify({ dispatch: v.dispatch, work: v.work, recommendation: v.recommendation }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'submitted',
        correlation: i.correlation,
        related: [v.dispatch, v.work],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  decideTow(i: Parameters<FieldReportPort['decideTow']>[0]) {
    const scope = 'post_field_reports_id_tow_decision',
      v = i.value
    return stopping<ReportOutcome<TowDecisionRefusal>>(this.db, async (m) => {
      // $1 all, $2 department, $3 assigned, $4 principal: the reach of the job the dispatch belongs to.
      const r = (
        await m.query(
          `select f.id,f.version,f.recommendation from field_report f
 join dispatch d on d.id=f.dispatch join job j on j.id=d.job
 where f.id=$5 AND ($1::boolean OR j.coordinator=(select id from staff where actor=$4) OR exists(select 1 from task t
  left join work_order w on w.id=t.work
  where (t.job=j.id OR w.job=j.id OR t.request=j.request)
  AND (($2::boolean AND t.department=(select department from staff where actor=$4))
   OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))
 for update of f`,
          [i.reach.all, i.reach.department, i.reach.assigned, i.principal, i.id],
        )
      )[0]
      if (!r) throw stopT('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (r.version !== i.version) throw stopT('stale')
      if (r.recommendation !== 'tow') throw stopT('not_tow')
      // The decision lives in the audit trail, once per report.
      if (
        (
          await m.query(
            `select 1 from audit_event where action='field_report_tow_decision' AND target=$1`,
            [r.id],
          )
        ).length > 0
      )
        throw stopT('decision_exists')
      await m.query(`update field_report set version=version+1,updated_at=now() where id=$1`, [r.id])
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,'field_report_tow_decision','field_report',$3,$4,$5,$6,now())`,
        [
          randomUUID(),
          i.principal,
          r.id,
          JSON.stringify({ decision: v.decision }),
          v.reason,
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: r.id,
        version: r.version + 1,
        state: v.decision === 'approve' ? 'tow_approved' : 'tow_rejected',
        correlation: i.correlation,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
