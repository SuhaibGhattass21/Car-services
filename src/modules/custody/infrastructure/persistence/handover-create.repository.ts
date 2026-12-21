import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  CreateHandoverOutcome,
  CreateHandoverRefusal,
  HandoverCreatePort,
} from '../../application/ports/handover-create.port'
import { OPEN_HANDOVER_STATES } from '../../domain/enums/handover-state.enum'

const stop = (outcome: CreateHandoverRefusal) =>
  new Stop<CreateHandoverOutcome>({ outcome } as CreateHandoverOutcome)
/** A little slack for clocks that disagree. */
const SKEW_MS = 60_000
// $1 all, $2 department, $3 assigned, $4 caller's principal. Job reach, or being on the crew of a live dispatch for it.
const REACH = `($1::boolean OR j.coordinator=(select id from staff where actor=$4) OR exists(select 1 from task t
 left join work_order w on w.id=t.work
 where (t.job=j.id OR w.job=j.id OR t.request=j.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4))))
 OR ($3::boolean AND exists(select 1 from dispatch d where d.job=j.id AND d.state in ('assigned','accepted','arrived')
   AND (select id from staff where actor=$4) IN (d.engineer,d.technician,d.driver))))`

export class HandoverCreateRepository implements HandoverCreatePort {
  constructor(private readonly db: DataSource) {}
  create(i: Parameters<HandoverCreatePort['create']>[0]) {
    const scope = 'post_custodies_id_handovers',
      v = i.value
    return stopping<CreateHandoverOutcome>(this.db, async (m) => {
      // The custody is found through a job the caller reaches, so one they cannot see is not found.
      const c = (
        await m.query(
          `select c.id,c.version,c.state from custody c where c.id=$5
 AND exists(select 1 from job j where j.custody=c.id AND ${REACH}) for update of c`,
          [i.reach.all, i.reach.department, i.reach.assigned, i.principal, i.custody],
        )
      )[0]
      if (!c) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (c.version !== i.version) throw stop('stale')
      if (c.state === 'returned') throw stop('custody_closed')
      const j = (
        await m.query(`select j.id from job j where j.id=$5 AND j.custody=$6 AND ${REACH}`, [
          i.reach.all,
          i.reach.department,
          i.reach.assigned,
          i.principal,
          v.job,
          c.id,
        ])
      )[0]
      if (!j) throw stop('job_not_in_custody')
      // A pickup brings the vehicle in; everything else moves a vehicle already held.
      if ((v.kind === 'pickup') !== (c.state === 'pending')) throw stop('wrong_custody_state')
      if (
        (
          await m.query(`select 1 from handover where job=$1 AND kind=$2 AND state=any($3) limit 1`, [
            j.id,
            v.kind,
            OPEN_HANDOVER_STATES,
          ])
        ).length > 0
      )
        throw stop('handover_open')
      const limit = Date.now() + SKEW_MS
      if (Date.parse(v.captured) > limit) throw stop('invalid_captured')
      if (
        v.pin_at &&
        (Date.parse(v.pin_at) > limit || Date.parse(v.pin_at) > Date.parse(v.captured) + SKEW_MS)
      )
        throw stop('invalid_pin')
      if (v.evidence?.length) {
        const ok = await m.query(
          `select a.id from asset a where a.id=any($1) AND a.state='clean' AND a.owner=$2
 AND not exists(select 1 from attachment t where t.asset=a.id AND t.target_type='handover')`,
          [v.evidence, i.principal],
        )
        if (ok.length !== v.evidence.length) throw stop('invalid_evidence')
      }
      if (
        v.exception &&
        (await m.query(`select 1 from exception_record where id=$1 AND state='approved'`, [v.exception]))
          .length === 0
      )
        throw stop('invalid_exception')
      const id = randomUUID()
      await m.query(
        `insert into handover(id,custody,job,kind,from_party,to_party,location,captured,lat,lon,pin_at,mileage,fuel_pct,
 exterior,interior,damage,belongings,keys,note,exception,state)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,'draft')`,
        [
          id,
          c.id,
          j.id,
          v.kind,
          v.from_party,
          v.to_party,
          v.location,
          v.captured,
          v.lat ?? null,
          v.lon ?? null,
          v.pin_at ?? null,
          v.mileage ?? null,
          v.fuel_pct ?? null,
          v.exterior ?? null,
          v.interior ?? null,
          v.damage ?? null,
          v.belongings ?? null,
          v.keys ?? null,
          v.note ?? null,
          v.exception ?? null,
        ],
      )
      for (const asset of v.evidence ?? [])
        await m.query(
          `insert into attachment(id,asset,target_type,target,purpose,visibility) values($1,$2,'handover',$3,'handover_evidence','operations')`,
          [randomUUID(), asset, id],
        )
      // The custody moves too, so two drafts cannot both rely on the same version.
      await m.query(`update custody set version=version+1,updated_at=now() where id=$1`, [c.id])
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,'handover_create','handover',$3,$4,null,$5,now())`,
        [
          randomUUID(),
          i.principal,
          id,
          JSON.stringify({ custody: c.id, job: j.id, kind: v.kind, evidence: v.evidence?.length ?? 0 }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'draft',
        correlation: i.correlation,
        related: [c.id, j.id],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
