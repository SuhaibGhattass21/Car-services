import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  LegTransitionPort,
  TransitionLegOutcome,
  TransitionLegRefusal,
} from '../../application/ports/leg-transition.port'
import { LEG_STEPS, OFFICE_EVENTS } from '../../domain/rules/leg.rules'
import { LEG_REACH } from './handover-reach.repository'

const stop = (outcome: TransitionLegRefusal) =>
  new Stop<TransitionLegOutcome>({ outcome } as TransitionLegOutcome)
type LegRow = {
  id: string
  version: number
  job: string
  custody: string
  offer: string | null
  departure: string | null
  arrival: string | null
  state: string
}

export class LegTransitionRepository implements LegTransitionPort {
  constructor(private readonly db: DataSource) {}
  /** A packet of the same job and custody as the leg. */
  private async packet(m: EntityManager, id: string | undefined, leg: LegRow) {
    if (!id) throw stop('handover_required')
    const h = (
      await m.query(
        `select h.id,h.state,h.lat,h.pin_at,h.exception from handover h where h.id=$1 AND h.job=$2 AND h.custody=$3`,
        [id, leg.job, leg.custody],
      )
    )[0]
    if (!h) throw stop('invalid_handover')
    return h as { id: string; state: string; lat: unknown; pin_at: unknown; exception: string | null }
  }
  transition(i: Parameters<LegTransitionPort['transition']>[0]) {
    const scope = 'post_legs_id_transition',
      v = i.value,
      step = LEG_STEPS[v.event]
    return stopping<TransitionLegOutcome>(this.db, async (m) => {
      const l = (
        await m.query(
          `select l.id,l.version,l.job,l.custody,l.offer,l.departure,l.arrival,l.state from leg l
 where l.id=$6 AND ${LEG_REACH} for update of l`,
          [i.reach.all, i.reach.department, i.reach.assigned, i.principal, false, i.leg],
        )
      )[0] as LegRow | undefined
      if (!l) throw stop('not_found')
      if (OFFICE_EVENTS.includes(v.event) && !i.reach.all && !i.reach.department)
        throw stop('event_not_allowed')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (l.version !== i.version) throw stop('stale')
      if (!step.from.includes(l.state as never)) throw stop('wrong_state')
      const set: string[] = ['state=$2', 'version=version+1', 'updated_at=now()']
      const vals: unknown[] = [l.id, step.to]
      const bind = (col: string, val: unknown) => {
        vals.push(val)
        set.push(`${col}=$${vals.length}`)
      }
      if (v.event === 'authorize') {
        const o = l.offer
          ? (await m.query(`select state from fee_offer where id=$1`, [l.offer]))[0]
          : undefined
        if (o?.state !== 'accepted') throw stop('fees_not_accepted')
        const c = (await m.query(`select state from custody where id=$1`, [l.custody]))[0]
        if (!c || c.state === 'returned') throw stop('custody_closed')
      } else if (v.event === 'depart') {
        const h = await this.packet(m, v.handover, l)
        if (h.id === l.arrival) throw stop('invalid_handover')
        if (h.state !== 'verified') throw stop('handover_not_verified')
        bind('departure', h.id)
        set.push('started=now()')
      } else if (v.event === 'arrive') {
        const h = await this.packet(m, v.handover, l)
        if (h.id === l.departure) throw stop('invalid_handover')
        if (!['pending', 'verified'].includes(h.state)) throw stop('handover_not_sealed')
        const excused =
          h.exception !== null &&
          (
            await m.query(
              `select 1 from exception_record where id=$1 AND state in ('approved','applied')`,
              [h.exception],
            )
          ).length > 0
        if (!((h.lat !== null && h.pin_at !== null) || excused)) throw stop('location_required')
        bind('arrival', h.id)
      } else if (v.event === 'complete') {
        const h = l.arrival
          ? (await m.query(`select state from handover where id=$1`, [l.arrival]))[0]
          : undefined
        if (h?.state !== 'verified') throw stop('receipt_not_verified')
        set.push('finished=now()')
      }
      await m.query(`update leg set ${set.join(',')} where id=$1`, vals)
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,'leg_transition','leg',$3,$4,$5,$6,now())`,
        [
          randomUUID(),
          i.principal,
          l.id,
          JSON.stringify({ event: v.event, from: l.state, to: step.to, handover: v.handover ?? null }),
          v.reason ?? null,
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: l.id,
        version: l.version + 1,
        state: step.to,
        correlation: i.correlation,
        related: [l.job, l.custody],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
