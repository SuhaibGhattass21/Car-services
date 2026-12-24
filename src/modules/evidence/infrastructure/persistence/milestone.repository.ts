import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { MilestoneOutcome, MilestonePort } from '../../application/ports/milestone.port'

const stop = (outcome: string) => new Stop<MilestoneOutcome>({ outcome })
/** $1 all, $2 department, $3 assigned, $4 caller; `j` is the job. */
const JOB_RULE = `($1::boolean OR j.coordinator=(select id from staff where actor=$4) OR exists(select 1 from task t
 left join work_order w on w.id=t.work
 where (t.job=j.id OR w.job=j.id OR t.request=j.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4))))
 OR ($3::boolean AND exists(select 1 from dispatch d where d.job=j.id AND d.state in ('assigned','accepted','arrived')
   AND (select id from staff where actor=$4) IN (d.engineer,d.technician,d.driver))))`

export class MilestoneRepository implements MilestonePort {
  constructor(private readonly db: DataSource) {}
  publish(i: Parameters<MilestonePort['publish']>[0]) {
    const scope = 'post_jobs_id_milestones',
      v = i.value
    return stopping<MilestoneOutcome>(this.db, async (m) => {
      const job = (
        await m.query(
          `select j.id,j.request,j.state from job j where j.id=$5 AND ${JOB_RULE} for update of j`,
          [i.reach.all, i.reach.department, i.reach.assigned, i.principal, i.job],
        )
      )[0]
      if (!job) throw stop('not_found')
      const me = (await m.query(`select id from staff where actor=$1 AND active`, [i.principal]))[0]
      if (!me) throw stop('not_staff')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (job.state === 'terminated') throw stop('terminated')
      // Each progress point is published to the customer once.
      if ((await m.query('select 1 from milestone where job=$1 AND code=$2', [job.id, v.code])).length)
        throw stop('published')
      if (v.eta && Date.parse(v.eta) < Date.now() - 60_000) throw stop('eta_past')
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
      await m.query(
        `insert into milestone(id,job,code,message_ar,message_en,eta,publisher,published)
 values($1,$2,$3,$4,$5,$6,$7,now())`,
        [i.id, job.id, v.code, v.message_ar, v.message_en, v.eta ?? null, me.id],
      )
      for (const a of v.evidence)
        await m.query(
          `insert into attachment(id,asset,target_type,target,purpose,visibility) values($1,$2,'milestone',$3,'evidence','customer')`,
          [randomUUID(), a, i.id],
        )
      // The notification is queued in this same transaction: both exist or neither does. It carries ids only.
      await m.query(
        `insert into outbox(id,topic,aggregate,revision,payload,dedupe,attempts,available)
 values($1,'milestone.published',$2,1,$3::jsonb,$4,0,now())`,
        [
          randomUUID(),
          i.id,
          JSON.stringify({ milestone: i.id, job: job.id, request: job.request, code: v.code }),
          `milestone:${job.id}:${v.code}`,
        ],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'milestone_publish','milestone',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.principal,
          i.id,
          JSON.stringify({ job: job.id, code: v.code, eta: !!v.eta, evidence: v.evidence.length }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: i.id,
        version: 1,
        state: 'published',
        correlation: i.correlation,
        related: [job.id],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
