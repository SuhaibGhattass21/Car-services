import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { CreateOfferOutcome, SupplierOfferPort } from '../../application/ports/supplier-offer.port'
import type { SupplierOffer } from '../../domain/rules/supplier-offer.rules'
import { JOB_RULE, reachArgs } from './purchase-reach.repository'

const stop = (outcome: string) => new Stop<CreateOfferOutcome>({ outcome })
const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const dec4 = (n: bigint) => `${n / 10_000n}.${(n % 10_000n).toString().padStart(4, '0')}`
/** An offer is reached through the job of the work order its part request is for. */
const REACH = `exists(select 1 from part_request r join work_order w ON w.id=r.work join job j ON j.id=w.job where r.id=o.part AND ${JOB_RULE})`
const COLS = `o.id,o.version,o.part,o.provider,o.cost,o.available,o.terms,
 ${T('o.created_at')} created_at,${T('o.updated_at')} updated_at,${T('o.valid_until')} valid_until`
const shape = (x: Record<string, unknown>): SupplierOffer => {
  for (const k of Object.keys(x)) if (x[k] === null) delete x[k]
  return { ...x, cost: Number(x.cost), available: Number(x.available) } as unknown as SupplierOffer
}

export class SupplierOfferRepository implements SupplierOfferPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<SupplierOfferPort['list']>[0],
    f: Parameters<SupplierOfferPort['list']>[1],
    self: string,
    r: Parameters<SupplierOfferPort['list']>[3],
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('o.updated_at')} mark from supplier_offer o where ${REACH}
 AND ($5::uuid IS NULL OR o.part=$5) AND ($6::uuid IS NULL OR o.provider=$6)
 AND ($7::timestamptz IS NULL OR o.updated_at>$7)
 AND ($8::timestamptz IS NULL OR (o.updated_at,o.id)>($8,$9::uuid))
 ORDER BY o.updated_at,o.id LIMIT $10`,
      [
        ...reachArgs(r, self),
        f.part ?? null,
        f.provider ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map((x: Record<string, unknown>) => ({ ...shape(x), mark: x.mark as string }))
  }
  async find(id: string, self: string, r: Parameters<SupplierOfferPort['find']>[2]) {
    const row = (
      await this.db.query(`select ${COLS} from supplier_offer o where o.id=$5 AND ${REACH}`, [
        ...reachArgs(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  create(i: Parameters<SupplierOfferPort['create']>[0]) {
    const scope = 'post_supplier_offers',
      v = i.value
    return stopping<CreateOfferOutcome>(this.db, async (m) => {
      const part = (
        await m.query(
          `select r.id,r.state,r.version from part_request r join work_order w ON w.id=r.work join job j ON j.id=w.job
 where r.id=$5 AND ${JOB_RULE} for update of r`,
          [...reachArgs(i.reach, i.principal), v.part],
        )
      )[0]
      if (!part) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (!['requested', 'sourcing', 'unavailable', 'available'].includes(part.state))
        throw stop('part_closed')
      const prov = (
        await m.query(`select id from provider where id=$1 AND kind='supplier' AND active`, [v.provider])
      )[0]
      if (!prov) throw stop('invalid_provider')
      if (v.valid_until && Date.parse(v.valid_until) <= Date.now()) throw stop('invalid_validity')
      const id = randomUUID()
      await m.query(
        `insert into supplier_offer(id,part,provider,cost,available,valid_until,terms) values($1,$2,$3,$4,$5,$6,$7)`,
        [
          id,
          part.id,
          v.provider,
          String(v.cost),
          dec4(v.available),
          v.valid_until ?? null,
          v.terms ?? null,
        ],
      )
      // The first answer from a supplier means sourcing has begun.
      if (part.state === 'requested')
        await m.query(
          `update part_request set state='sourcing',version=version+1,updated_at=now() where id=$1`,
          [part.id],
        )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'supplier_offer_create','supplier_offer',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.principal,
          id,
          JSON.stringify({
            part: part.id,
            provider: v.provider,
            cost: v.cost,
            available: dec4(v.available),
          }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'offered',
        correlation: i.correlation,
        related: [part.id, v.provider],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
