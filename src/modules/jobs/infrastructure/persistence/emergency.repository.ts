import { createHash, randomUUID } from 'node:crypto'
import type { Redis } from 'ioredis'
import type { DataSource, EntityManager } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import { normalizePlate } from '../../../customers/domain/rules/vehicle.rules'
import type {
  ContactOutcome,
  Created,
  EmergencyOutcome,
  EmergencyRefusal,
  EmergencyPort,
  Resent,
} from '../../application/ports/emergency.port'
import {
  hazardOf,
  MAX_OPEN_GUEST_REQUESTS,
  methodOf,
  refOf,
  verificationOf,
} from '../../domain/rules/emergency.rules'

const stop = (outcome: EmergencyRefusal) =>
  new Stop<EmergencyOutcome<never>>({ outcome } as EmergencyOutcome<never>)
const LIMIT = 5,
  WINDOW_SECONDS = 900 // Proposed throttle shared with the other phone codes. Not an approved policy.
class Rollback extends Error {
  constructor(readonly result: ContactOutcome) {
    super('rollback')
  }
}
async function newChallenge(
  m: EntityManager,
  i: { challenge: string; digest: string; expires: Date },
  request: string,
  phone: string,
) {
  // A fresh code replaces earlier open ones for this request.
  await m.query(
    `update challenge set expires_at=now(),updated_at=now(),version=version+1
 where purpose='contact' AND target=$1 AND consumed_at IS NULL AND expires_at>now()`,
    [request],
  )
  await m.query(
    `insert into challenge(id,phone,purpose,target,code_hash,expires_at,attempts) values($1,$2,'contact',$3,$4,$5,0)`,
    [i.challenge, phone, request, i.digest, i.expires],
  )
}

export class EmergencyRepository implements EmergencyPort {
  constructor(
    private readonly db: DataSource,
    private readonly redis: Redis,
  ) {}
  async allowed(phone: string) {
    const k = 'otp:phone:' + createHash('sha256').update(phone).digest('hex').slice(0, 32)
    const n = await this.redis.incr(k)
    if (n === 1) await this.redis.expire(k, WINDOW_SECONDS)
    return n <= LIMIT
  }
  create(i: Parameters<EmergencyPort['create']>[0]) {
    const scope = 'post_emergency',
      v = i.value
    return stopping<EmergencyOutcome<Created>>(this.db, async (m) => {
      await claimKey<Created>(m, scope, i.key, i.requestHash, null)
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
      // One vehicle per plate. A plate that is already known is used as it is, and says nothing about its owner.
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
      await m.query(`select pg_advisory_xact_lock(hashtext($1))`, ['guest:' + v.phone])
      const open = (
        await m.query(
          `select count(*)::int n from request where guest_phone=$1 AND owner IS NULL AND verified_at IS NULL
 AND state='submitted' AND created_at>now()-interval '1 day'`,
          [v.phone],
        )
      )[0].n
      if (open >= MAX_OPEN_GUEST_REQUESTS) throw stop('busy')
      const t = v.triage,
        ref = refOf(i.id)
      await m.query(
        `insert into request(id,ref,guest_phone,contact_name,verification,vehicle,channel,priority,hazard,issue,address,lat,lon,method,state)
 values($1,$2,$3,$4,'pending',$5,'app','emergency',$6,$7,$8,$9,$10,$11,'submitted')`,
        [
          i.id,
          ref,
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
      await newChallenge(m, i, i.id, v.phone)
      // Sent before commit, so a failed send leaves nothing behind and keeps the key.
      await i.deliver(v.phone)
      // The log keeps no phone, name or address.
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,NULL,'emergency_create','request',$2,$3,$4,now())`,
        [
          randomUUID(),
          i.id,
          JSON.stringify({ services: v.service_ids.length, hazard: hazardOf(t) }),
          i.correlation,
        ],
      )
      const result: Created = { id: i.id, version: 1, challenge_id: i.challenge, ref }
      await saveReceipt(m, scope, i.key, result)
      return { outcome: 'done', result }
    })
  }
  async contact(i: Parameters<EmergencyPort['contact']>[0]): Promise<ContactOutcome> {
    try {
      return await this.db.transaction(async (m) => {
        const ch = (
          await m.query(
            `select id,code_hash from challenge where id=$1 AND purpose='contact' AND target=$2
 AND consumed_at IS NULL AND expires_at>now() AND attempts<5 for update`,
            [i.challenge, i.request],
          )
        )[0]
        if (!ch) return { status: 'invalid' } as const
        if (!i.matches(ch.id, ch.code_hash)) {
          // The burned attempt must survive, so this path commits.
          await m.query(
            `update challenge set attempts=attempts+1,updated_at=now(),version=version+1 where id=$1`,
            [ch.id],
          )
          return { status: 'invalid' } as const
        }
        // The key is claimed last so a wrong code never spends it.
        const claimed = await m.query(
          `insert into dedup(id,scope,key,request_hash,result,expires)
 values($1,'post_emergency_id_contact',$2,$3,'{"status":"verified"}',now()+interval '24 hours')
 on conflict (scope,key) do nothing returning id`,
          [randomUUID(), i.key, i.requestHash],
        )
        if (claimed.length === 0) throw new Rollback({ status: 'replay' })
        await m.query(
          `update challenge set consumed_at=now(),updated_at=now(),version=version+1 where id=$1`,
          [ch.id],
        )
        // Verified by code. This activates no account.
        const [rows] = (await m.query(
          `update request set verified_at=coalesce(verified_at,now()),verification='otp',updated_at=now(),version=version+1
 where id=$1 returning id`,
          [i.request],
        )) as [{ id: string }[], number]
        if (rows.length === 0) return { status: 'invalid' } as const
        await m.query(
          `insert into audit_event(id,actor,action,target_type,target,correlation,occurred)
 values($1,NULL,'emergency_contact_verified','request',$2,$3,now())`,
          [randomUUID(), i.request, i.correlation],
        )
        return { status: 'verified', request: i.request } as const
      })
    } catch (e) {
      if (e instanceof Rollback) return e.result
      throw e
    }
  }
  resend(i: Parameters<EmergencyPort['resend']>[0]) {
    const scope = 'post_emergency_id_resend'
    return stopping<EmergencyOutcome<Resent>>(this.db, async (m) => {
      await claimKey<Resent>(m, scope, i.key, i.requestHash, null)
      const req = (
        await m.query(`select id from request where id=$1 AND guest_phone=$2 AND owner IS NULL`, [
          i.request,
          i.phone,
        ])
      )[0]
      // An unknown request, or the wrong number, gets the same answer and no message.
      const result: Resent = {
        challenge_id: req ? i.challenge : randomUUID(),
        expires_at: i.expires.toISOString(),
      }
      if (req) {
        await newChallenge(m, i, req.id, i.phone)
        await i.deliver(i.phone)
      }
      await saveReceipt(m, scope, i.key, result)
      return { outcome: 'done', result }
    })
  }
  evidence(i: Parameters<EmergencyPort['evidence']>[0]) {
    const scope = 'post_emergency_id_evidence'
    return stopping<EmergencyOutcome<Receipt>>(this.db, async (m) => {
      const req = (
        await m.query(`select id,version from request where id=$1 for update`, [i.request])
      )[0]
      if (!req) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (req.version !== i.version) throw stop('stale')
      // Files the guest uploaded for this request, with no owner, that came out clean.
      const ok = await m.query(
        `select a.id from asset a where a.id=any($1) AND a.owner IS NULL AND a.state='clean'
 AND exists(select 1 from attachment t where t.asset=a.id AND t.target_type='request' AND t.target=$2)`,
        [i.assets, i.request],
      )
      if (ok.length !== i.assets.length) throw stop('invalid_asset')
      await m.query(
        `update attachment set visibility='related',updated_at=now(),version=version+1
 where asset=any($1) AND target_type='request' AND target=$2`,
        [i.assets, i.request],
      )
      const [upd] = (await m.query(
        `update request set updated_at=now(),version=version+1 where id=$1 returning version`,
        [i.request],
      )) as [{ version: number }[], number]
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,NULL,'emergency_evidence','request',$2,$3,$4,now())`,
        [randomUUID(), i.request, JSON.stringify({ assets: i.assets.length }), i.correlation],
      )
      const receipt: Receipt = {
        id: i.request,
        version: upd[0].version,
        state: 'evidence_attached',
        correlation: i.correlation,
        related: i.assets,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', result: receipt }
    })
  }
}
