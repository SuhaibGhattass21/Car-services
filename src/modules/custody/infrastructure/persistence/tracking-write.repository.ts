import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { TrackingWritePort } from '../../application/ports/tracking-write.port'
import { POSITION_SKEW_MS } from '../../domain/rules/tracking.rules'
import { JOB_REACH, TRACKING_REACH } from './handover-reach.repository'

type Create = Awaited<ReturnType<TrackingWritePort['create']>>
type End = Awaited<ReturnType<TrackingWritePort['end']>>
type Ingest = Awaited<ReturnType<TrackingWritePort['ingest']>>
const stop = <T>(outcome: string) => new Stop<T>({ outcome } as T)
const audit = `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,$3,'tracking',$4,$5,$6,$7,now())`
/** A reading this recent brings an interrupted tracking back to active. */
const FRESH_SECONDS = 300

export class TrackingWriteRepository implements TrackingWritePort {
  constructor(private readonly db: DataSource) {}
  create(i: Parameters<TrackingWritePort['create']>[0]) {
    const scope = 'post_tracking',
      v = i.value
    return stopping<Create>(this.db, async (m) => {
      const reach = [i.reach.all, i.reach.department, i.reach.assigned, i.principal, false]
      // Narrow scopes work through a job they reach; only organization scope can bind a bare unit.
      if (!i.reach.all && !v.job) throw stop<Create>('not_found')
      let job: { id: string; vehicle: string; state: string } | undefined
      if (v.job) {
        job = (
          await m.query(
            `select j.id,j.vehicle,j.state from job j where j.id=$6 AND ${JOB_REACH} for update of j`,
            [...reach, v.job],
          )
        )[0]
        if (!job) throw stop<Create>('not_found')
      }
      const subject = v.vehicle
        ? (await m.query(`select id from vehicle where id=$1`, [v.vehicle]))[0]
        : (await m.query(`select id from fleet_unit where id=$1`, [v.unit]))[0]
      if (!subject) throw stop<Create>('not_found')
      const a = (
        await m.query(
          `select id,vehicle,unit,device,start_at,end_at from location_authority where id=$1 for update`,
          [v.authority],
        )
      )[0]
      if (!a) throw stop<Create>('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      const live =
        (v.vehicle ? a.vehicle === v.vehicle : a.unit === v.unit) &&
        a.device === v.device &&
        a.start_at.getTime() <= Date.now() &&
        (a.end_at === null || a.end_at.getTime() > Date.now())
      if (!live) throw stop<Create>('invalid_authority')
      if (
        job &&
        (['closed', 'terminated'].includes(job.state) || (v.vehicle && job.vehicle !== v.vehicle))
      )
        throw stop<Create>('invalid_association')
      if (
        (await m.query(`select 1 from tracking where authority=$1 AND state<>'ended' limit 1`, [a.id]))
          .length > 0
      )
        throw stop<Create>('tracking_exists')
      const id = randomUUID()
      await m.query(
        `insert into tracking(id,job,vehicle,unit,device,authority,starts,state)
 values($1,$2,$3,$4,$5,$6,now(),'active')`,
        [id, v.job ?? null, v.vehicle ?? null, v.unit ?? null, v.device, a.id],
      )
      await m.query(audit, [
        randomUUID(),
        i.principal,
        'tracking_create',
        id,
        JSON.stringify({ job: v.job ?? null, vehicle: v.vehicle ?? null, unit: v.unit ?? null }),
        null,
        i.correlation,
      ])
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'active',
        correlation: i.correlation,
        related: [v.vehicle ?? (v.unit as string), a.id],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  end(i: Parameters<TrackingWritePort['end']>[0]) {
    const scope = 'post_tracking_id_end'
    return stopping<End>(this.db, async (m) => {
      const t = (
        await m.query(
          `select t.id,t.version,t.state,t.authority from tracking t where t.id=$6 AND ($1::boolean OR ${TRACKING_REACH}) for update of t`,
          [i.reach.all, i.reach.department, i.reach.assigned, i.principal, false, i.id],
        )
      )[0]
      if (!t) throw stop<End>('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (t.version !== i.version) throw stop<End>('stale')
      if (t.state === 'ended') throw stop<End>('already_ended')
      await m.query(
        `update tracking set state='ended',ends=now(),version=version+1,updated_at=now() where id=$1`,
        [t.id],
      )
      await m.query(audit, [
        randomUUID(),
        i.principal,
        'tracking_end',
        t.id,
        JSON.stringify({ from: t.state }),
        i.value.reason,
        i.correlation,
      ])
      const receipt: Receipt = {
        id: t.id,
        version: t.version + 1,
        state: 'ended',
        correlation: i.correlation,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  ingest(i: Parameters<TrackingWritePort['ingest']>[0]) {
    const scope = 'post_tracking_id_positions'
    return stopping<Ingest>(this.db, async (m) => {
      const t = (
        await m.query(
          `select t.id,t.version,t.state,t.device,t.starts,t.authority from tracking t where t.id=$1 for update`,
          [i.id],
        )
      )[0]
      if (!t) throw stop<Ingest>('not_found')
      // The session's own device must be the one the source is bound to.
      const s = (await m.query(`select device from session_record where id=$1`, [i.session]))[0]
      if (!s || s.device !== t.device) throw stop<Ingest>('device_not_bound')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (t.state === 'ended') throw stop<Ingest>('already_ended')
      const a = (await m.query(`select end_at from location_authority where id=$1`, [t.authority]))[0]
      if (a?.end_at && a.end_at.getTime() <= Date.now()) throw stop<Ingest>('authority_ended')
      const limit = Date.now() + POSITION_SKEW_MS
      for (const p of i.points) {
        const at = Date.parse(p.captured)
        if (at < t.starts.getTime() || at > limit) throw stop<Ingest>('invalid_point')
      }
      let fresh = false
      for (const p of i.points) {
        // A reading seen before is not stored again.
        await m.query(
          `insert into position(id,tracking,event_key,captured,received,lat,lon,accuracy_m,source)
 values($1,$2,$3,$4,now(),$5,$6,$7,'device') on conflict (tracking,event_key) do nothing`,
          [randomUUID(), t.id, p.event_key, p.captured, p.lat, p.lon, p.accuracy_m ?? null],
        )
        if (Date.parse(p.captured) >= Date.now() - FRESH_SECONDS * 1000) fresh = true
      }
      let version = t.version,
        state = t.state
      if (state === 'interrupted' && fresh) {
        state = 'active'
        version += 1
        await m.query(`update tracking set state='active',version=$2,updated_at=now() where id=$1`, [
          t.id,
          version,
        ])
      }
      const receipt: Receipt = { id: t.id, version, state, correlation: i.correlation }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
