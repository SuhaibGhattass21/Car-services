import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { PartOutcome, PartRequestPort } from '../../application/ports/part-request.port'
import { OPEN_PART_STATES, type PartRequest } from '../../domain/rules/part-request.rules'
import { JOB_RULE, reachArgs } from './purchase-reach.repository'

const stop = (outcome: string) => new Stop<PartOutcome>({ outcome })
const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const dec4 = (n: bigint) => `${n / 10_000n}.${(n % 10_000n).toString().padStart(4, '0')}`
/** A part request is reached through the job of its work order. */
const REACH = `exists(select 1 from work_order w join job j ON j.id=w.job where w.id=r.work AND ${JOB_RULE})`
const COLS = `r.id,r.version,r.work,r.description,r.qty,r.unit,r.specification,r.condition,r.brand,r.notes,r.requested_by,r.state,
 ${T('r.created_at')} created_at,${T('r.updated_at')} updated_at,${T('r.needed')} needed`
const shape = (x: Record<string, unknown>): PartRequest => {
  for (const k of Object.keys(x)) if (x[k] === null) delete x[k]
  return { ...x, qty: Number(x.qty) } as unknown as PartRequest
}
/** The hold a part request puts on its work order is recognised by this reason. */
const holdReason = (id: string) => `Part unavailable (${id})`

export class PartRequestRepository implements PartRequestPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<PartRequestPort['list']>[0],
    f: Parameters<PartRequestPort['list']>[1],
    self: string,
    r: Parameters<PartRequestPort['list']>[3],
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('r.updated_at')} mark from part_request r where ${REACH}
 AND ($5::uuid IS NULL OR r.work=$5) AND ($6::uuid IS NULL OR r.requested_by=$6) AND ($7::text IS NULL OR r.state=$7)
 AND ($8::timestamptz IS NULL OR r.updated_at>$8)
 AND ($9::timestamptz IS NULL OR (r.updated_at,r.id)>($9,$10::uuid))
 ORDER BY r.updated_at,r.id LIMIT $11`,
      [
        ...reachArgs(r, self),
        f.work ?? null,
        f.requested_by ?? null,
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map((x: Record<string, unknown>) => ({ ...shape(x), mark: x.mark as string }))
  }
  async find(id: string, self: string, r: Parameters<PartRequestPort['find']>[2]) {
    const row = (
      await this.db.query(`select ${COLS} from part_request r where r.id=$5 AND ${REACH}`, [
        ...reachArgs(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  private async audit(
    m: EntityManager,
    actor: string,
    action: string,
    id: string,
    data: unknown,
    correlation: string,
  ) {
    await m.query(
      `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,$3,'part_request',$4,$5,$6,now())`,
      [randomUUID(), actor, action, id, JSON.stringify(data), correlation],
    )
  }

  create(i: Parameters<PartRequestPort['create']>[0]) {
    const scope = 'post_part_requests',
      v = i.value
    return stopping<PartOutcome>(this.db, async (m) => {
      const staff = (await m.query(`select id from staff where actor=$1`, [i.principal]))[0]?.id as
        string | undefined
      if (!staff) throw stop('not_staff')
      const w = (
        await m.query(
          `select w.id,w.state from work_order w
 where w.id=$5 AND exists(select 1 from job j where j.id=w.job AND ${JOB_RULE}) for update of w`,
          [...reachArgs(i.reach, i.principal), v.work],
        )
      )[0]
      if (!w) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (['completed', 'cancelled'].includes(w.state)) throw stop('work_closed')
      if (v.needed && Date.parse(v.needed) <= Date.now()) throw stop('invalid_needed')
      const id = randomUUID()
      await m.query(
        `insert into part_request(id,work,description,qty,unit,specification,condition,brand,notes,requested_by,needed,state)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'requested')`,
        [
          id,
          w.id,
          v.description,
          dec4(v.qty),
          v.unit,
          v.specification,
          v.condition,
          v.brand ?? null,
          v.notes ?? null,
          staff,
          v.needed ?? null,
        ],
      )
      await this.audit(
        m,
        i.principal,
        'part_request_create',
        id,
        { work: w.id, qty: dec4(v.qty) },
        i.correlation,
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'requested',
        correlation: i.correlation,
        related: [w.id],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }

  act(i: Parameters<PartRequestPort['act']>[0]) {
    const a = i.action,
      scope = `post_part_requests_id_${a.type}`
    return stopping<PartOutcome>(this.db, async (m) => {
      const staff = (
        await m.query(`select id,department from staff where actor=$1`, [i.principal])
      )[0] as { id: string; department: string } | undefined
      if (!staff) throw stop('not_staff')
      const p = (
        await m.query(
          `select r.*,w.job,j.request job_request from part_request r join work_order w ON w.id=r.work join job j ON j.id=w.job
 where r.id=$5 AND ${JOB_RULE} for update of r`,
          [...reachArgs(i.reach, i.principal), i.id],
        )
      )[0]
      if (!p) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (p.version !== i.version) throw stop('stale')
      if (!OPEN_PART_STATES.includes(p.state)) throw stop('not_actionable')
      const reason = holdReason(p.id)
      const release = () =>
        m.query(
          `update job_hold set cleared=now(),cleared_by=$2,version=version+1,updated_at=now() where work=$1 AND reason=$3 AND cleared IS NULL`,
          [p.work, staff.id, reason],
        )
      const state = a.type === 'cancel' ? 'cancelled' : a.state
      if (a.type === 'availability') {
        if (a.offer) {
          const o = (
            await m.query(`select available,valid_until from supplier_offer where id=$1 AND part=$2`, [
              a.offer,
              p.id,
            ])
          )[0]
          if (
            !o ||
            Number(o.available) + 1e-9 < Number(p.qty) ||
            (o.valid_until && new Date(o.valid_until).getTime() <= Date.now())
          )
            throw stop('invalid_offer')
        }
        if (a.state === 'unavailable') {
          // Affected work waits until Procurement confirms the specification can be had.
          const open = await m.query(
            `select 1 from job_hold where work=$1 AND reason=$2 AND cleared IS NULL`,
            [p.work, reason],
          )
          if (!open.length)
            await m.query(
              `insert into job_hold(id,request,job,work,department,reason,next_action,opened) values($1,$2,$3,$4,$5,$6,$7,now())`,
              [
                randomUUID(),
                p.job_request,
                p.job,
                p.work,
                staff.department,
                reason,
                'Procurement confirms the approved specification is available',
              ],
            )
        } else await release()
      } else await release()
      await m.query(`update part_request set state=$2,version=version+1,updated_at=now() where id=$1`, [
        p.id,
        state,
      ])
      await this.audit(
        m,
        i.principal,
        a.type === 'cancel' ? 'part_request_cancel' : 'part_request_availability',
        p.id,
        a.type === 'cancel' ? { reason: a.reason } : { state: a.state, offer: a.offer ?? null },
        i.correlation,
      )
      const receipt: Receipt = {
        id: p.id,
        version: p.version + 1,
        state,
        correlation: i.correlation,
        related: [p.work, ...(a.type === 'availability' && a.offer ? [a.offer] : [])],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
