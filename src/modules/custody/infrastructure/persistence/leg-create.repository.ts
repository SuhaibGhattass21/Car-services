import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  CreateLegOutcome,
  CreateLegRefusal,
  LegCreatePort,
} from '../../application/ports/leg-create.port'
import { JOB_REACH } from './handover-reach.repository'

const stop = (outcome: CreateLegRefusal) => new Stop<CreateLegOutcome>({ outcome } as CreateLegOutcome)

export class LegCreateRepository implements LegCreatePort {
  constructor(private readonly db: DataSource) {}
  create(i: Parameters<LegCreatePort['create']>[0]) {
    const scope = 'post_legs',
      v = i.value
    return stopping<CreateLegOutcome>(this.db, async (m) => {
      const j = (
        await m.query(
          `select j.id,j.custody,j.request from job j where j.id=$6 AND ${JOB_REACH} for update of j`,
          [i.reach.all, i.reach.department, i.reach.assigned, i.principal, false, v.job],
        )
      )[0]
      if (!j) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (j.custody !== v.custody) throw stop('job_not_in_custody')
      const c = (await m.query(`select state from custody where id=$1`, [v.custody]))[0]
      if (!c || c.state === 'returned') throw stop('custody_closed')
      if (
        v.dispatch &&
        (await m.query(`select 1 from dispatch where id=$1 AND job=$2`, [v.dispatch, j.id])).length === 0
      )
        throw stop('invalid_dispatch')
      if (
        v.offer &&
        (
          await m.query(
            `select 1 from fee_offer where id=$1 AND request=$2 AND state not in ('rejected','superseded')`,
            [v.offer, j.request],
          )
        ).length === 0
      )
        throw stop('invalid_offer')
      const id = randomUUID()
      await m.query(
        `insert into leg(id,job,custody,dispatch,kind,mode,origin,destination,offer,planned,state)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'planned')`,
        [
          id,
          j.id,
          v.custody,
          v.dispatch ?? null,
          v.kind,
          v.mode,
          v.origin,
          v.destination,
          v.offer ?? null,
          v.planned,
        ],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,'leg_create','leg',$3,$4,null,$5,now())`,
        [
          randomUUID(),
          i.principal,
          id,
          JSON.stringify({ job: j.id, custody: v.custody, kind: v.kind, mode: v.mode }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'planned',
        correlation: i.correlation,
        related: [j.id, v.custody],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
