import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  RequestOutcome,
  RequestReach,
  RequestRefusal,
  RequestPort,
} from '../../application/ports/request.port'
import { hazardOf, verificationOf } from '../../domain/rules/emergency.rules'

const stop = (outcome: RequestRefusal) => new Stop<RequestOutcome>({ outcome } as RequestOutcome)
const T = (c: string) => `to_char(r.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `r.id,r.version,r.ref,r.owner,r.guest_phone,r.contact_name,${T('verified_at')} verified_at,r.verification,r.vehicle,r.channel,r.priority,r.hazard,r.issue,r.district,r.address,r.lat,r.lon,${T('preferred_at')} preferred_at,r.method,r.creator,r.parent_job,r.state,${T('created_at')} created_at,${T('updated_at')} updated_at`
// $1 all, $2 department, $3 assigned, $4 caller's principal. A creator and a job's coordinator reach their own requests.
const REACH = `($1::boolean OR r.creator=$4
 OR exists(select 1 from job c where c.request=r.id AND c.coordinator=(select id from staff where actor=$4))
 OR exists(select 1 from task t
 left join job j on j.id=t.job left join work_order w on w.id=t.work left join job jw on jw.id=w.job
 where r.id IN (t.request,j.request,jw.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`
const shape = (r: Record<string, unknown>) => {
  for (const k of [
    'owner',
    'verified_at',
    'district',
    'address',
    'lat',
    'lon',
    'preferred_at',
    'creator',
    'parent_job',
  ])
    if (r[k] === null) delete r[k]
  for (const k of ['lat', 'lon']) if (k in r) r[k] = Number(r[k])
  return r as never
}
/** Request ref, from the id. */
const refOf = (id: string) => 'RQ-' + id.replace(/-/g, '').slice(0, 12).toUpperCase()
const OPEN = ['submitted', 'review', 'fees', 'held', 'confirmed']

export class RequestRepository implements RequestPort {
  constructor(private readonly db: DataSource) {}
  async find(id: string, self: string, x: RequestReach) {
    const rows = await this.db.query(`select ${COLS} from request r where r.id=$5 AND ${REACH}`, [
      x.all,
      x.department,
      x.assigned,
      self,
      id,
    ])
    return rows[0] ? shape(rows[0]) : null
  }
  async list(
    p: Parameters<RequestPort['list']>[0],
    f: Parameters<RequestPort['list']>[1],
    self: string,
    x: RequestReach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from request r where ${REACH}
 AND ($5::uuid IS NULL OR r.owner=$5) AND ($6::uuid IS NULL OR r.vehicle=$6) AND ($7::uuid IS NULL OR r.district=$7)
 AND ($8::uuid IS NULL OR r.creator=$8) AND ($9::uuid IS NULL OR r.parent_job=$9)
 AND ($10::text IS NULL OR r.state=$10) AND ($11::timestamptz IS NULL OR r.updated_at>$11)
 AND ($12::timestamptz IS NULL OR (r.updated_at,r.id)>($12,$13::uuid))
 ORDER BY r.updated_at,r.id LIMIT $14`,
      [
        x.all,
        x.department,
        x.assigned,
        self,
        f.owner ?? null,
        f.vehicle ?? null,
        f.district ?? null,
        f.creator ?? null,
        f.parent_job ?? null,
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  create(i: Parameters<RequestPort['create']>[0]) {
    const scope = 'post_requests',
      v = i.value
    return stopping<RequestOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      const staff = i.actor.kind !== 'customer'
      // Who the request is for.
      let ownerId: string | undefined,
        behalf = staff
      if (staff) {
        if (!v.customer) throw stop('customer_required')
        ownerId = v.customer
      } else {
        const me = (await m.query(`select id from customer where actor=$1`, [i.actor.principal]))[0]
        if (!me) throw stop('not_authorized')
        ownerId = v.customer ?? me.id
        if (ownerId !== me.id) {
          behalf = true
          // A representative acts only on a current authorization for this customer and vehicle.
          const ok = v.authorization
            ? (
                await m.query(
                  `select 1 from representative r join request q on q.id=r.request
 where r.id=$1 AND r.owner=$2 AND r.delegate=$3 AND r.revoked_at IS NULL AND r.can_request AND q.vehicle=$4`,
                  [v.authorization, ownerId, i.actor.principal, v.vehicle],
                )
              )[0]
            : null
          if (!ok) throw stop('not_authorized')
        }
      }
      const owner = (
        await m.query(
          `select c.id,c.full_name,p.phone from customer c join principal p on p.id=c.actor
 where c.id=$1 AND p.state='active'`,
          [ownerId],
        )
      )[0]
      if (!owner?.phone) throw stop('invalid_customer')
      const own = await m.query(
        `select 1 from ownership where customer=$1 AND vehicle=$2 AND ends IS NULL`,
        [owner.id, v.vehicle],
      )
      if (own.length === 0) throw stop('invalid_vehicle')
      const services = await m.query(
        `select id from service where id=any($1) AND active AND priority IN ($2,'either')`,
        [v.service_ids, v.priority],
      )
      if (services.length !== v.service_ids.length) throw stop('invalid_service')
      // A suspected duplicate does not block. The open requests for this vehicle are returned as related.
      const dup = (await m.query(
        `select id from request where owner=$1 AND vehicle=$2 AND state=any($3) order by created_at,id`,
        [owner.id, v.vehicle, OPEN],
      )) as { id: string }[]
      const t = v.triage
      await m.query(
        `insert into request(id,ref,owner,guest_phone,contact_name,verified_at,verification,vehicle,channel,priority,hazard,issue,address,lat,lon,preferred_at,method,creator,state)
 values($1,$2,$3,$4,$5,now(),$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'submitted')`,
        [
          i.id,
          refOf(i.id),
          owner.id,
          owner.phone,
          owner.full_name,
          staff ? 'manual' : 'otp',
          v.vehicle,
          staff ? 'call_center' : 'app',
          v.priority,
          t ? hazardOf(t) : false,
          v.issue,
          v.address ?? null,
          v.lat ?? null,
          v.lon ?? null,
          v.preferred_at ?? null,
          v.method,
          i.actor.principal,
        ],
      )
      for (const s of v.service_ids)
        await m.query(`insert into request_item(id,request,service) values($1,$2,$3)`, [
          randomUUID(),
          i.id,
          s,
        ])
      if (t)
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
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'request_create','request',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.actor.principal,
          i.id,
          JSON.stringify({
            owner: owner.id,
            priority: v.priority,
            services: v.service_ids.length,
            on_behalf: behalf,
          }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: i.id,
        version: 1,
        state: 'submitted',
        correlation: i.correlation,
        ...(dup.length > 0 ? { related: dup.map((d) => d.id) } : {}),
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
