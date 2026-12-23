import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { CreateQcOutcome, QcPort } from '../../application/ports/qc.port'
import { qcVerdict, type QcReport } from '../../domain/rules/qc.rules'
import { JOB_RULE, reachArgs } from './qc-reach.repository'

const stop = (outcome: string) => new Stop<CreateQcOutcome>({ outcome })
const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const clean = <X extends Record<string, unknown>>(x: X) => {
  for (const k of Object.keys(x)) if (x[k] === null) delete x[k]
  return x
}

export class QcRepository implements QcPort {
  constructor(private readonly db: DataSource) {}
  async results(
    work: string,
    p: Parameters<QcPort['results']>[1],
    self: string,
    r: Parameters<QcPort['results']>[3],
  ) {
    const found = await this.db.query(
      `select 1 from work_order w join job j on j.id=w.job where w.id=$5 AND ${JOB_RULE}`,
      [...reachArgs(r, self), work],
    )
    if (found.length === 0) return null
    const rows = await this.db.query(
      `select q.id,q.version,q.work,q.form,q.method,q.reviewer,q.findings,q.critical,q.result,
 ${T('q.created_at')} created_at,${T('q.updated_at')} updated_at,${T('q.decided')} decided,${T('q.updated_at')} mark,
 coalesce((select json_agg(json_build_object('criterion',i.criterion,'result',i.result,'critical',i.critical,
  'note',i.note,'corrective',i.corrective) order by i.criterion) from qc_item i where i.report=q.id),'[]'::json) items
 from qc_report q where q.work=$1 AND ($2::timestamptz IS NULL OR q.updated_at>$2)
 AND ($3::timestamptz IS NULL OR (q.updated_at,q.id)>($3,$4::uuid))
 ORDER BY q.updated_at,q.id LIMIT $5`,
      [work, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
    return rows.map((x: Record<string, unknown>) => {
      clean(x)
      x.items = (x.items as Record<string, unknown>[]).map(clean)
      return x as unknown as QcReport & { mark: string }
    })
  }
  create(i: Parameters<QcPort['create']>[0]) {
    const scope = 'post_work_orders_id_qc',
      v = i.value
    return stopping<CreateQcOutcome>(this.db, async (m) => {
      const reviewer = (await m.query(`select id from staff where actor=$1`, [i.principal]))[0]?.id as
        string | undefined
      if (!reviewer) throw stop('not_staff')
      const w = (
        await m.query(
          `select w.id,w.state from work_order w join job j on j.id=w.job where w.id=$5 AND ${JOB_RULE} for update of w`,
          [...reachArgs(i.reach, i.principal), i.work],
        )
      )[0]
      if (!w) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (!['in_progress', 'completed'].includes(w.state)) throw stop('work_not_reviewable')
      const form = (
        await m.query(
          `select s.work,s.template,t.kind from submission s join template t on t.id=s.template where s.id=$1`,
          [v.form],
        )
      )[0]
      if (!form || form.work !== w.id || form.kind !== 'qc') throw stop('invalid_form')
      if ((await m.query(`select 1 from qc_report where form=$1`, [v.form])).length > 0)
        throw stop('form_in_use')
      // Independence: nobody who diagnosed or repaired this work may also sign it off.
      const involved = await m.query(
        `select 1 from diagnosis where work=$1 AND author=$2
 union all select 1 from repair_log where work=$1 AND technician=$2`,
        [w.id, reviewer],
      )
      if (involved.length > 0) throw stop('not_independent')
      const qs = (await m.query(`select id,critical,required from question where template=$1`, [
        form.template,
      ])) as { id: string; critical: boolean; required: boolean }[]
      const byId = new Map(qs.map((q) => [q.id, q]))
      if (v.items.some((x) => !byId.has(x.criterion))) throw stop('invalid_item')
      const checked = new Set(v.items.map((x) => x.criterion))
      if (qs.some((q) => (q.critical || q.required) && !checked.has(q.id))) throw stop('incomplete')
      const lines = v.items.map((x) => ({ ...x, critical: byId.get(x.criterion)!.critical }))
      const verdict = qcVerdict(lines)
      const evidence = v.evidence ?? []
      if (evidence.length > 0) {
        const ok = await m.query(
          `select a.id from asset a where a.id=any($1) AND a.state='clean' AND a.owner=$2
 AND not exists(select 1 from attachment t where t.asset=a.id)`,
          [evidence, i.principal],
        )
        if (ok.length !== evidence.length) throw stop('invalid_evidence')
      }
      const id = randomUUID()
      await m.query(
        `insert into qc_report(id,work,form,method,reviewer,findings,critical,result,decided)
 values($1,$2,$3,$4,$5,$6,$7,$8,now())`,
        [id, w.id, v.form, v.method, reviewer, v.findings, verdict.critical, verdict.result],
      )
      for (const l of lines)
        await m.query(
          `insert into qc_item(id,report,criterion,result,critical,note,corrective) values($1,$2,$3,$4,$5,$6,$7)`,
          [randomUUID(), id, l.criterion, l.result, l.critical, l.note ?? null, l.corrective ?? null],
        )
      for (const asset of evidence)
        await m.query(
          `insert into attachment(id,asset,target_type,target,purpose,visibility) values($1,$2,'qc_report',$3,'qc_evidence','operations')`,
          [randomUUID(), asset, id],
        )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'qc_record','qc_report',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.principal,
          id,
          JSON.stringify({
            work: w.id,
            form: v.form,
            result: verdict.result,
            critical: verdict.critical,
            items: lines.length,
          }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: verdict.result,
        correlation: i.correlation,
        related: [w.id, v.form],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
