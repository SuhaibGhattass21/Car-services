import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  CreateDispatchOutcome,
  CreateDispatchRefusal,
  DispatchCreatePort,
} from '../../application/ports/dispatch-create.port'
import { crewOf, missingChecks } from '../../domain/rules/dispatch-create.rules'

const stop = (outcome: CreateDispatchRefusal) =>
  new Stop<CreateDispatchOutcome>({ outcome } as CreateDispatchOutcome)
// $1 all, $2 department, $3 assigned, $4 caller's principal. The reach every job operation uses.
const REACH = `($1::boolean OR j.coordinator=(select id from staff where actor=$4) OR exists(select 1 from task t
 left join work_order w on w.id=t.work
 where (t.job=j.id OR w.job=j.id OR t.request=j.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`

export class DispatchCreateRepository implements DispatchCreatePort {
  constructor(private readonly db: DataSource) {}
  create(i: Parameters<DispatchCreatePort['create']>[0]) {
    const scope = 'post_jobs_id_dispatch',
      v = i.value
    return stopping<CreateDispatchOutcome>(this.db, async (m) => {
      const j = (
        await m.query(
          `select j.id,j.version,j.state,j.request from job j where j.id=$5 AND ${REACH} for update of j`,
          [i.reach.all, i.reach.department, i.reach.assigned, i.principal, i.job],
        )
      )[0]
      if (!j) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (j.version !== i.version) throw stop('stale')
      if (!['confirmed', 'active'].includes(j.state)) throw stop('job_not_open')
      // The district comes from the request, never from the caller.
      const district = (
        await m.query(
          `select d.id from request r join district d on d.id=r.district where r.id=$1 AND d.active`,
          [j.request],
        )
      )[0]
      if (!district) throw stop('no_district')
      if (
        (
          await m.query(
            `select 1 from dispatch where job=$1 AND state IN ('assigned','accepted','arrived') limit 1`,
            [j.id],
          )
        ).length > 0
      )
        throw stop('dispatch_exists')
      const team = (
        await m.query(`select id,district,status from team where id=$1 for update`, [v.team])
      )[0]
      if (!team) throw stop('invalid_team')
      // No cross-district fallback, however near the team is.
      if (team.district !== district.id) throw stop('cross_district')
      if (team.status !== 'available') throw stop('team_unavailable')
      if (Date.parse(v.eta) <= Date.now()) throw stop('invalid_eta')
      if (missingChecks(v.readiness).length > 0) throw stop('not_ready')
      const crew = crewOf(v)
      if (new Set(crew).size !== crew.length) throw stop('invalid_crew')
      if (crew.length > 0) {
        if (
          (await m.query(`select count(*)::int n from staff where id=any($1) AND active`, [crew]))[0]
            .n !== crew.length
        )
          throw stop('invalid_crew')
        const onTeam = (
          await m.query(
            `select count(distinct staff)::int n from team_member
 where team=$1 AND staff=any($2) AND starts<=now() AND (ends IS NULL OR ends>now())`,
            [team.id, crew],
          )
        )[0].n
        if (onTeam !== crew.length) throw stop('not_on_team')
        const onShift = (
          await m.query(
            `select count(distinct staff)::int n from shift
 where staff=any($1) AND state IN ('planned','active') AND starts<=now() AND ends>=now()`,
            [crew],
          )
        )[0].n
        if (onShift !== crew.length) throw stop('not_on_shift')
        if (
          (
            await m.query(
              `select 1 from dispatch where state IN ('assigned','accepted','arrived')
 AND (engineer=any($1) OR technician=any($1) OR driver=any($1)) limit 1`,
              [crew],
            )
          ).length > 0
        )
          throw stop('crew_busy')
      }
      if (v.unit) {
        const unit = (
          await m.query(
            `select 1 from fleet_unit where id=$1 AND status='available' AND (team IS NULL OR team=$2) for update`,
            [v.unit, team.id],
          )
        )[0]
        if (!unit) throw stop('invalid_unit')
      }
      if (
        v.tow_provider &&
        (await m.query(`select 1 from provider where id=$1 AND kind='tow' AND active`, [v.tow_provider]))
          .length === 0
      )
        throw stop('invalid_provider')
      const id = randomUUID()
      await m.query(
        `insert into dispatch(id,job,team,district,engineer,technician,driver,unit,tow_provider,origin,destination,route,eta,readiness,assigned,state)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,now(),'assigned')`,
        [
          id,
          j.id,
          team.id,
          district.id,
          v.engineer ?? null,
          v.technician ?? null,
          v.driver ?? null,
          v.unit ?? null,
          v.tow_provider ?? null,
          v.origin,
          v.destination ?? null,
          v.route ?? null,
          v.eta,
          JSON.stringify({ ...v.readiness, district: district.id }),
        ],
      )
      await m.query(`update team set status='busy',updated_at=now(),version=version+1 where id=$1`, [
        team.id,
      ])
      if (v.unit)
        await m.query(
          `update fleet_unit set status='busy',updated_at=now(),version=version+1 where id=$1`,
          [v.unit],
        )
      await m.query(`update job set updated_at=now(),version=version+1 where id=$1`, [j.id])
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'job_dispatch','dispatch',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.principal,
          id,
          JSON.stringify({ job: j.id, team: team.id, district: district.id, eta: v.eta }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'assigned',
        correlation: i.correlation,
        related: [j.id, team.id, ...(v.unit ? [v.unit] : [])],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
