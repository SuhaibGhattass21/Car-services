import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  VehicleOutcome,
  VehicleReach,
  VehicleReceipt,
  VehicleRefusal,
  VehiclePort,
} from '../../application/ports/vehicle.port'
import { normalizePlate } from '../../domain/rules/vehicle.rules'
import { TRANSFER_SKEW_MINUTES } from '../../domain/rules/vehicle.rules'

const stop = (outcome: VehicleRefusal) => new Stop<VehicleOutcome>({ outcome } as VehicleOutcome)
const T = (c: string, a = 'v') => `to_char(${a}.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `v.id,v.version,v.make,v.model,v.model_year,v.plate,v.normalized_plate,v.color,v.vin,v.mileage,${T('created_at')} created_at,${T('updated_at')} updated_at`
// $1 all, $2 department, $3 assigned, $4 caller's principal. Reached through tasks on the vehicle's requests, jobs or work.
const REACH = `($1::boolean OR exists(select 1 from task t
 left join request r on r.id=t.request left join job j on j.id=t.job
 left join work_order w on w.id=t.work left join job jw on jw.id=w.job
 where (r.vehicle=v.id OR j.vehicle=v.id OR jw.vehicle=v.id)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`
const args = (r: VehicleReach, self: string) => [r.all, r.department, r.assigned, self]
const shape = (r: Record<string, unknown>) => {
  for (const k of ['color', 'vin', 'mileage']) if (r[k] === null) delete r[k]
  return r as never
}
/** A replayed refusal that was saved as a marker. */
const unreplay = (
  out: VehicleOutcome | { outcome: 'replay'; receipt: VehicleReceipt & { review?: boolean } },
) =>
  out.outcome === 'replay' && 'review' in out.receipt && out.receipt.review
    ? ({ outcome: 'review' } as VehicleOutcome)
    : (out as VehicleOutcome)
const ownsNow = (m: EntityManager, vehicle: string, actor: string) =>
  m.query(
    `select 1 from ownership o join customer c on c.id=o.customer
 where o.vehicle=$1 AND o.ends IS NULL AND c.actor=$2`,
    [vehicle, actor],
  )
async function lookupsOk(
  m: EntityManager,
  make: string | null,
  model: string | null,
  color: string | null,
) {
  const r = (
    await m.query(
      `select (select 1 from lookup where id=$1 AND family='make' AND active) mk,
 ($2::uuid IS NULL OR exists(select 1 from lookup where id=$2 AND family='model' AND parent=$1 AND active)) md,
 ($3::uuid IS NULL OR exists(select 1 from lookup where id=$3 AND family='color' AND active)) col`,
      [make, model, color],
    )
  )[0]
  return !!(r.mk && r.md && r.col)
}

export class VehicleRepository implements VehiclePort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<VehiclePort['list']>[0],
    f: Parameters<VehiclePort['list']>[1],
    self: string,
    x: VehicleReach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from vehicle v where ${REACH}
 AND ($5::uuid IS NULL OR v.make=$5) AND ($6::uuid IS NULL OR v.model=$6) AND ($7::uuid IS NULL OR v.color=$7)
 AND ($8::timestamptz IS NULL OR v.updated_at>$8)
 AND ($9::timestamptz IS NULL OR (v.updated_at,v.id)>($9,$10::uuid))
 ORDER BY v.updated_at,v.id LIMIT $11`,
      [
        ...args(x, self),
        f.make ?? null,
        f.model ?? null,
        f.color ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, x: VehicleReach) {
    const row = (
      await this.db.query(`select ${COLS} from vehicle v where v.id=$5 AND ${REACH}`, [
        ...args(x, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  async register(i: Parameters<VehiclePort['register']>[0]) {
    const scope = 'post_vehicles',
      v = i.value
    return unreplay(
      await stopping<VehicleOutcome>(this.db, async (m) => {
        await claimKey<VehicleReceipt>(m, scope, i.key, i.requestHash, null)
        const owner = (
          await m.query(
            i.byCustomer
              ? `select id from customer where actor=$1`
              : `select id from customer where id=$1`,
            [i.byCustomer ? i.actor : v.customer_id],
          )
        )[0]
        if (!owner) throw stop('unknown_customer')
        if (!(await lookupsOk(m, v.make, v.model, v.color ?? null))) throw stop('invalid_reference')
        const norm = normalizePlate(v.plate)
        await m.query(`select pg_advisory_xact_lock(hashtext($1))`, ['plate:' + norm])
        const have = (
          await m.query(`select id,version from vehicle where normalized_plate=$1`, [norm])
        )[0]
        let receipt: VehicleReceipt & { review?: boolean }
        if (have) {
          const mine = (
            await m.query(`select id from ownership where vehicle=$1 AND customer=$2 AND ends IS NULL`, [
              have.id,
              owner.id,
            ])
          )[0]
          if (mine)
            receipt = {
              id: have.id,
              version: have.version,
              state: 'duplicate',
              correlation: i.correlation,
              related: [mine.id],
            }
          else {
            // A plate held by someone else, or by no one, is a review case. Nothing is said about the holder.
            await m.query(
              `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'vehicle_duplicate_claim','vehicle',$3,$4,$5,now())`,
              [randomUUID(), i.actor, have.id, JSON.stringify({ claimant: owner.id }), i.correlation],
            )
            receipt = {
              id: have.id,
              version: have.version,
              state: 'review',
              correlation: i.correlation,
              review: true,
            }
            await saveReceipt(m, scope, i.key, receipt)
            return { outcome: 'review' } as VehicleOutcome
          }
        } else {
          await m.query(
            `insert into vehicle(id,make,model,model_year,plate,normalized_plate,color,vin,mileage) values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [
              i.id,
              v.make,
              v.model,
              v.model_year,
              v.plate,
              norm,
              v.color ?? null,
              v.vin ?? null,
              v.mileage ?? null,
            ],
          )
          const own = randomUUID()
          await m.query(
            `insert into ownership(id,customer,vehicle,starts,declaration) values($1,$2,$3,now(),now())`,
            [own, owner.id, i.id],
          )
          await m.query(
            `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'vehicle_register','vehicle',$3,$4,$5,now())`,
            [
              randomUUID(),
              i.actor,
              i.id,
              JSON.stringify({ plate: norm, customer: owner.id }),
              i.correlation,
            ],
          )
          receipt = {
            id: i.id,
            version: 1,
            state: 'registered',
            correlation: i.correlation,
            related: [own],
          }
        }
        await saveReceipt(m, scope, i.key, receipt)
        return { outcome: 'done', receipt }
      }),
    )
  }
  patch(i: Parameters<VehiclePort['patch']>[0]) {
    const scope = 'patch_vehicles_id',
      p = i.value
    return stopping<VehicleOutcome>(this.db, async (m) => {
      const row = (await m.query(`select v.* from vehicle v where v.id=$1 for update`, [i.id]))[0]
      if (!row) throw stop('not_found')
      // The current owner, or staff holding a task on it. Anyone else sees nothing.
      const seen = i.byCustomer
        ? await ownsNow(m, i.id, i.actor)
        : await m.query(`select 1 from vehicle v where v.id=$5 AND ${REACH}`, [
            ...args(i.reach, i.actor),
            i.id,
          ])
      if (!seen[0]) throw stop('not_found')
      await claimKey<VehicleReceipt>(m, scope, i.key, i.requestHash, null)
      if (row.version !== i.version) throw stop('stale')
      if (i.byCustomer && p.notes !== undefined) throw stop('restricted')
      if (p.color && !(await lookupsOk(m, row.make, null, p.color))) throw stop('invalid_reference')
      if (p.mileage !== undefined && row.mileage !== null && p.mileage < row.mileage)
        throw stop('mileage_decrease')
      const before: Record<string, unknown> = {},
        after: Record<string, unknown> = {}
      for (const [k, val] of Object.entries(p))
        if (row[k] !== val) {
          before[k] = k === 'notes' ? undefined : row[k]
          after[k] = k === 'notes' ? '(changed)' : val
        }
      if (Object.keys(after).length === 0) throw stop('no_change')
      // Column names come from the domain's fixed set, never from the request.
      const cols = Object.keys(p).filter((k) => row[k] !== (p as Record<string, unknown>)[k])
      const [upd] = (await m.query(
        `update vehicle set ${cols.map((c, n) => `${c}=$${n + 2}`).join(',')},updated_at=now(),version=version+1 where id=$1 returning version`,
        [i.id, ...cols.map((c) => (p as Record<string, unknown>)[c])],
      )) as [{ version: number }[], number]
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,correlation,occurred)
 values($1,$2,'vehicle_update','vehicle',$3,$4,$5,$6,now())`,
        [randomUUID(), i.actor, i.id, JSON.stringify(before), JSON.stringify(after), i.correlation],
      )
      const receipt: VehicleReceipt = {
        id: i.id,
        version: upd[0].version,
        state: 'updated',
        correlation: i.correlation,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  async history(id: string, p: Parameters<VehiclePort['history']>[1], self: string) {
    const me = (await this.db.query(`select id from customer where actor=$1`, [self]))[0]
    if (!me) return null
    // Past and present owners may ask. What they see is their own jobs and those a seller shared.
    const known = await this.db.query(`select 1 from ownership where vehicle=$1 AND customer=$2`, [
      id,
      me.id,
    ])
    if (!known[0]) return null
    return this.db
      .query(
        `select j.id,j.ref,j.state,${T('closed_at', 'j')} closed_at,${T('updated_at', 'j')} mark from job j
 where j.vehicle=$1
 AND (j.owner=$2 OR j.id IN (select hs.original_job from history_share hs join ownership o ON o.id=hs.ownership where o.customer=$2 AND o.vehicle=$1))
 AND ($3::timestamptz IS NULL OR j.updated_at>$3)
 AND ($4::timestamptz IS NULL OR (j.updated_at,j.id)>($4,$5::uuid))
 ORDER BY j.updated_at,j.id LIMIT $6`,
        [id, me.id, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
      )
      .then((rows: Record<string, unknown>[]) =>
        rows.map((r) => {
          if (r.closed_at === null) delete r.closed_at
          return r as never
        }),
      )
  }
  async technical(id: string, self: string) {
    const row = (
      await this.db.query(
        `select v.id,v.notes,v.mileage,v.vin from vehicle v where v.id=$5 AND ${REACH}`,
        [false, false, true, self, id],
      )
    )[0]
    if (!row) return null
    for (const k of ['notes', 'mileage', 'vin']) if (row[k] === null) delete row[k]
    return row
  }
  transfer(i: Parameters<VehiclePort['transfer']>[0]) {
    const scope = 'post_vehicles_id_transfer',
      t = i.value
    return stopping<VehicleOutcome>(this.db, async (m) => {
      const row = (await m.query(`select version from vehicle where id=$1 for update`, [i.id]))[0]
      if (!row) throw stop('not_found')
      await claimKey<VehicleReceipt>(m, scope, i.key, i.requestHash, null)
      if (row.version !== i.version) throw stop('stale')
      const admin = (await m.query(`select id from staff where actor=$1 AND active`, [i.actor]))[0]
      if (!admin) throw stop('no_staff')
      const cur = (
        await m.query(
          `select id,customer,starts from ownership where vehicle=$1 AND ends IS NULL for update`,
          [i.id],
        )
      )[0]
      if (!cur) throw stop('no_owner')
      if (!(await m.query(`select 1 from customer where id=$1`, [t.new_customer]))[0])
        throw stop('unknown_customer')
      if (cur.customer === t.new_customer) throw stop('same_owner')
      const at = new Date(t.effective_at).getTime()
      if (at < new Date(cur.starts).getTime() || at > Date.now() + TRANSFER_SKEW_MINUTES * 60_000)
        throw stop('bad_date')
      if (!(await m.query(`select 1 from asset where id=$1 AND state='clean'`, [t.consent]))[0])
        throw stop('bad_consent')
      if (t.shared_jobs.length) {
        const ok = await m.query(`select id from job where id=any($1) AND vehicle=$2 AND owner=$3`, [
          t.shared_jobs,
          i.id,
          cur.customer,
        ])
        if (ok.length !== t.shared_jobs.length) throw stop('bad_jobs')
      }
      // One step: the old relationship ends and the new one begins, with nothing in between.
      await m.query(`update ownership set ends=$2,updated_at=now(),version=version+1 where id=$1`, [
        cur.id,
        t.effective_at,
      ])
      const next = randomUUID()
      await m.query(
        `insert into ownership(id,customer,vehicle,starts,declaration,verified_by,consent) values($1,$2,$3,$4,now(),$5,$6)`,
        [next, t.new_customer, i.id, t.effective_at, admin.id, t.consent],
      )
      for (const job of t.shared_jobs)
        await m.query(
          `insert into history_share(id,ownership,original_job,consent) values($1,$2,$3,$4)`,
          [randomUUID(), next, job, t.consent],
        )
      const [upd] = (await m.query(
        `update vehicle set updated_at=now(),version=version+1 where id=$1 returning version`,
        [i.id],
      )) as [{ version: number }[], number]
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,correlation,occurred)
 values($1,$2,'vehicle_transfer','vehicle',$3,$4,$5,$6,now())`,
        [
          randomUUID(),
          i.actor,
          i.id,
          JSON.stringify({ customer: cur.customer }),
          JSON.stringify({
            customer: t.new_customer,
            effective_at: t.effective_at,
            shared_jobs: t.shared_jobs.length,
          }),
          i.correlation,
        ],
      )
      const receipt: VehicleReceipt = {
        id: i.id,
        version: upd[0].version,
        state: 'transferred',
        correlation: i.correlation,
        related: [next],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
