import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { WorkshopReach } from '../../application/ports/diagnosis-read.port'
import type { ReservationPort } from '../../application/ports/reservation.port'
import { JOB_OF_WORK, JOB_RULE, reachArgs, T } from './diagnosis-reach.repository'

type Create = Awaited<ReturnType<ReservationPort['create']>>
type End = Awaited<ReturnType<ReservationPort['end']>>
const stop = <X>(outcome: string) => new Stop<X>({ outcome } as X)
/** A reservation is reached through the job of its work order. */
const REACH = `${JOB_OF_WORK}r.work AND ${JOB_RULE})`
const COLS = `r.id,r.version,r.work,r.resource,r.priority,r.state,
 ${['created_at', 'updated_at', 'starts', 'ends'].map((c) => `${T('r', c)} ${c}`).join(',')}`

export class ReservationRepository implements ReservationPort {
  constructor(private readonly db: DataSource) {}
  list(
    p: Parameters<ReservationPort['list']>[0],
    f: Parameters<ReservationPort['list']>[1],
    self: string,
    r: WorkshopReach,
  ) {
    return this.db.query(
      `select ${COLS},${T('r', 'updated_at')} mark from reservation r where ${REACH}
 AND ($5::uuid IS NULL OR r.work=$5) AND ($6::uuid IS NULL OR r.resource=$6)
 AND ($7::text IS NULL OR r.state=$7)
 AND ($8::timestamptz IS NULL OR r.updated_at>$8)
 AND ($9::timestamptz IS NULL OR (r.updated_at,r.id)>($9,$10::uuid))
 ORDER BY r.updated_at,r.id LIMIT $11`,
      [
        ...reachArgs(r, self),
        f.work ?? null,
        f.resource ?? null,
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
  }
  async find(id: string, self: string, r: WorkshopReach) {
    const row = (
      await this.db.query(`select ${COLS} from reservation r where r.id=$5 AND ${REACH}`, [
        ...reachArgs(r, self),
        id,
      ])
    )[0]
    return row ?? null
  }
  create(i: Parameters<ReservationPort['create']>[0]) {
    const scope = 'post_reservations',
      v = i.value
    return stopping<Create>(this.db, async (m) => {
      const w = (
        await m.query(
          `select w.id,w.state from work_order w where w.id=$5
 AND exists(select 1 from job j where j.id=w.job AND ${JOB_RULE}) for update of w`,
          [...reachArgs(i.reach, i.principal), v.work],
        )
      )[0]
      if (!w) throw stop<Create>('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (['completed', 'cancelled'].includes(w.state)) throw stop<Create>('work_closed')
      // Locking the resource serializes bookings on it, so two overlapping ones cannot both pass.
      const res = (
        await m.query(
          `select s.id from resource s join provider p on p.id=s.workshop
 where s.id=$1 AND s.available AND p.internal AND p.active for update of s`,
          [v.resource],
        )
      )[0]
      if (!res) throw stop<Create>('invalid_resource')
      if (Date.parse(v.ends) <= Date.now()) throw stop<Create>('invalid_window')
      const clash = await m.query(
        `select 1 from reservation where resource=$1 AND state='booked' AND starts<$3 AND ends>$2 limit 1`,
        [v.resource, v.starts, v.ends],
      )
      if (clash.length > 0) throw stop<Create>('resource_busy')
      const id = randomUUID()
      await m.query(
        `insert into reservation(id,work,resource,starts,ends,priority,state) values($1,$2,$3,$4,$5,$6,'booked')`,
        [id, w.id, v.resource, v.starts, v.ends, v.priority],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,'reservation_create','reservation',$3,$4,null,$5,now())`,
        [
          randomUUID(),
          i.principal,
          id,
          JSON.stringify({ work: w.id, resource: v.resource }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'booked',
        correlation: i.correlation,
        related: [w.id, v.resource],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  end(i: Parameters<ReservationPort['end']>[0]) {
    const scope = `post_reservations_id_${i.how}`,
      to = i.how === 'cancel' ? 'cancelled' : 'released'
    return stopping<End>(this.db, async (m) => {
      const x = (
        await m.query(
          `select r.id,r.version,r.state,r.work,r.resource,r.starts<=now() started from reservation r
 where r.id=$5 AND ${REACH} for update of r`,
          [...reachArgs(i.reach, i.principal), i.id],
        )
      )[0]
      if (!x) throw stop<End>('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (x.version !== i.version) throw stop<End>('stale')
      if (x.state !== 'booked') throw stop<End>('not_booked')
      // Cancelling frees an unused booking; releasing ends occupancy that began.
      if (i.how === 'cancel' && x.started) throw stop<End>('already_started')
      if (i.how === 'release' && !x.started) throw stop<End>('not_started')
      await m.query(`update reservation set state=$2,version=version+1,updated_at=now() where id=$1`, [
        x.id,
        to,
      ])
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,reason,correlation,occurred)
 values($1,$2,$3,'reservation',$4,null,$5,$6,$7,now())`,
        [
          randomUUID(),
          i.principal,
          `reservation_${i.how}`,
          x.id,
          JSON.stringify({ from: x.state, to }),
          i.reason,
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: x.id,
        version: x.version + 1,
        state: to,
        correlation: i.correlation,
        related: [x.work, x.resource],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
