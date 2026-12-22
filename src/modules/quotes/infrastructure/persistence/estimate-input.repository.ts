import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  EstimateInputOutcome,
  EstimateInputPort,
} from '../../application/ports/estimate-input.port'
import { JOB_RULE, reachArgs } from './quote-reach.repository'

const stop = (outcome: string) => new Stop<EstimateInputOutcome>({ outcome })

export class EstimateInputRepository implements EstimateInputPort {
  constructor(private readonly db: DataSource) {}
  send(i: Parameters<EstimateInputPort['send']>[0]) {
    const scope = 'post_jobs_id_estimate_inputs',
      v = i.value
    return stopping<EstimateInputOutcome>(this.db, async (m) => {
      const j = (
        await m.query(
          `select j.id,j.version,j.state,j.request from job j where j.id=$5 AND ${JOB_RULE} for update of j`,
          [...reachArgs(i.reach, i.principal), i.job],
        )
      )[0]
      if (!j) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (j.version !== i.version) throw stop('stale')
      if (!['confirmed', 'active'].includes(j.state)) throw stop('job_not_open')
      const w = (
        await m.query(`select id,state from work_order where id=$1 AND job=$2`, [v.work, j.id])
      )[0]
      if (!w) throw stop('invalid_work')
      if (['completed', 'cancelled'].includes(w.state)) throw stop('work_closed')
      if (v.diagnosis) {
        const d = (
          await m.query(`select state from diagnosis where id=$1 AND work=$2`, [v.diagnosis, w.id])
        )[0]
        if (!d) throw stop('invalid_diagnosis')
        if (d.state !== 'validated') throw stop('diagnosis_not_validated')
      }
      if (v.supplier_offers?.length) {
        const ok = await m.query(
          `select o.id from supplier_offer o join part_request pr on pr.id=o.part
 where o.id=any($1) AND pr.work=$2 AND pr.state<>'cancelled' AND (o.valid_until IS NULL OR o.valid_until>now())`,
          [v.supplier_offers, w.id],
        )
        if (ok.length !== v.supplier_offers.length) throw stop('invalid_offers')
      }
      // Finance receives it: the lowest-code role that may read estimates.
      const reviewer = (
        await m.query(
          `select ro.id,ro.department from role ro
 where ro.active AND ro.department IS NOT NULL
 AND exists(select 1 from grant_rule g where g.role=ro.id AND g.active AND g.operation='get_jobs_id_estimates')
 order by ro.code limit 1`,
        )
      )[0]
      if (!reviewer) throw stop('no_reviewer')
      const task = randomUUID()
      await m.query(
        `insert into task(id,department,role,request,job,work,kind,target_type,target,state)
 values($1,$2,$3,$4,$5,$6,'estimate_review','job',$5,'queued')`,
        [task, reviewer.department, reviewer.id, j.request, j.id, w.id],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'estimate_inputs_send','job',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.principal,
          j.id,
          JSON.stringify({
            task,
            work: w.id,
            diagnosis: v.diagnosis ?? null,
            supplier_offers: v.supplier_offers ?? [],
          }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: task,
        version: 1,
        state: 'queued',
        correlation: i.correlation,
        related: [j.id, w.id, ...(v.diagnosis ? [v.diagnosis] : []), ...(v.supplier_offers ?? [])],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
