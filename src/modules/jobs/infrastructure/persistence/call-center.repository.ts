import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import { normalizePlate } from '../../../customers/domain/rules/vehicle.rules'
import type {
  CallCenterPort,
  CallCenterOutcome,
  CallCenterRefusal,
} from '../../application/ports/call-center.port'
import { hazardOf, methodOf, refOf, verificationOf } from '../../domain/rules/emergency.rules'

const stop = (outcome: CallCenterRefusal) =>
  new Stop<CallCenterOutcome>({ outcome } as CallCenterOutcome)

export class CallCenterRepository implements CallCenterPort {
  constructor(private readonly db: DataSource) {}
  create(i: Parameters<CallCenterPort['create']>[0]) {
    const scope = 'post_call_center_emergencies',
      v = i.value
    return stopping<CallCenterOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      const services = await m.query(
        `select id from service where id=any($1) AND active AND priority IN ('emergency','either')`,
        [v.service_ids],
      )
      if (services.length !== v.service_ids.length) throw stop('invalid_service')
      const ok = (
        await m.query(
          `select (select 1 from lookup where id=$1 AND family='make' AND active) mk,
 (select 1 from lookup where id=$2 AND family='model' AND parent=$1 AND active) md`,
          [v.vehicle.make, v.vehicle.model],
        )
      )[0]
      if (!ok.mk || !ok.md) throw stop('invalid_reference')
      // One vehicle per plate. A known plate is used as it is.
      const norm = normalizePlate(v.vehicle.plate)
      await m.query(`select pg_advisory_xact_lock(hashtext($1))`, ['plate:' + norm])
      let vehicle = (await m.query(`select id from vehicle where normalized_plate=$1`, [norm]))[0]?.id
      if (!vehicle) {
        vehicle = randomUUID()
        await m.query(
          `insert into vehicle(id,make,model,model_year,plate,normalized_plate) values($1,$2,$3,$4,$5,$6)`,
          [vehicle, v.vehicle.make, v.vehicle.model, v.vehicle.model_year, v.vehicle.plate, norm],
        )
      }
      const t = v.triage
      // The caller's number is not verified yet, so the request stays unverified until the contact check is done.
      await m.query(
        `insert into request(id,ref,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,lat,lon,method,state)
 values($1,$2,$3,$4,'pending',$5,'call_center','emergency',$6,$7,$8,$9,$10,$11,'submitted')`,
        [
          i.id,
          refOf(i.id),
          v.phone,
          v.name,
          vehicle,
          hazardOf(t),
          v.issue,
          v.address ?? null,
          v.lat ?? null,
          v.lon ?? null,
          methodOf(t),
        ],
      )
      for (const s of v.service_ids)
        await m.query(`insert into request_item(id,request,service) values($1,$2,$3)`, [
          randomUUID(),
          i.id,
          s,
        ])
      await m.query(
        `insert into triage(id,request,starts,smoke,leak,hot,fuel_smell,road_hazard,preference,notes,verification)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          randomUUID(),
          i.id,
          t.starts,
          t.smoke,
          t.leak,
          t.hot,
          t.fuel_smell,
          t.road_hazard,
          t.preference,
          t.notes ?? null,
          verificationOf(t),
        ],
      )
      // The log keeps no phone, name or address.
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'call_center_emergency_create','request',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.actor,
          i.id,
          JSON.stringify({ services: v.service_ids.length, hazard: hazardOf(t) }),
          i.correlation,
        ],
      )
      const receipt: Receipt = { id: i.id, version: 1, state: 'submitted', correlation: i.correlation }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
