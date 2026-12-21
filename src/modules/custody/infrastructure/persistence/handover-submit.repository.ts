import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  HandoverSubmitPort,
  SubmitHandoverOutcome,
  SubmitHandoverRefusal,
} from '../../application/ports/handover-submit.port'
import {
  checklistGaps,
  FRESH_PIN_SECONDS,
  handoverDigest,
  SKEW_MS,
} from '../../domain/rules/handover.rules'
import { HANDOVER_REACH, PACKET_COLS } from './handover-reach.repository'

const stop = (outcome: SubmitHandoverRefusal) =>
  new Stop<SubmitHandoverOutcome>({ outcome } as SubmitHandoverOutcome)

export class HandoverSubmitRepository implements HandoverSubmitPort {
  constructor(private readonly db: DataSource) {}
  submit(i: Parameters<HandoverSubmitPort['submit']>[0]) {
    const scope = 'post_handovers_id_submit',
      v = i.value
    return stopping<SubmitHandoverOutcome>(this.db, async (m) => {
      const h = (
        await m.query(
          `select ${PACKET_COLS} from handover h where h.id=$6 AND ${HANDOVER_REACH} for update of h`,
          [i.reach.all, i.reach.department, i.reach.assigned, i.principal, false, i.id],
        )
      )[0]
      if (!h) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (h.version !== i.version) throw stop('stale')
      if (h.state !== 'draft') throw stop('not_draft')
      // What the packet will say once sealed: the draft, with what this call adds.
      const packet = {
        ...h,
        lat: v.lat ?? h.lat,
        lon: v.lon ?? h.lon,
        pin_at: v.pin_at ?? h.pin_at,
        exception: v.exception ?? h.exception,
      }
      const now = Date.now()
      if (
        packet.pin_at &&
        (Date.parse(packet.pin_at) > now + SKEW_MS ||
          Date.parse(packet.pin_at) < now - FRESH_PIN_SECONDS * 1000)
      )
        throw stop('stale_pin')
      if (checklistGaps(packet).length > 0) throw stop('incomplete_checklist')
      if (
        packet.exception &&
        (
          await m.query(`select 1 from exception_record where id=$1 AND state<>'rejected'`, [
            packet.exception,
          ])
        ).length === 0
      )
        throw stop('invalid_exception')
      const excused = Boolean(packet.exception)
      if ((!packet.pin_at || packet.lat === null) && !excused) throw stop('location_required')
      if (v.evidence.length > 0) {
        const ok = await m.query(
          `select a.id from asset a where a.id=any($1) AND a.state='clean' AND a.owner=$2
 AND not exists(select 1 from attachment t where t.asset=a.id AND t.target_type='handover')`,
          [v.evidence, i.principal],
        )
        if (ok.length !== v.evidence.length) throw stop('invalid_evidence')
      }
      for (const asset of v.evidence)
        await m.query(
          `insert into attachment(id,asset,target_type,target,purpose,visibility) values($1,$2,'handover',$3,'handover_evidence','operations')`,
          [randomUUID(), asset, h.id],
        )
      const files = (
        await m.query(`select asset from attachment where target_type='handover' AND target=$1`, [h.id])
      ).map((r: { asset: string }) => r.asset)
      if (files.length === 0 && !excused) throw stop('evidence_required')
      const digest = handoverDigest(packet, files)
      await m.query(
        `update handover set lat=$2,lon=$3,pin_at=$4,exception=$5,digest=$6,state='pending',version=version+1,updated_at=now()
 where id=$1`,
        [h.id, packet.lat, packet.lon, packet.pin_at, packet.exception, digest],
      )
      // Sealing shares the packet with the parties who must sign it.
      await m.query(
        `update attachment set visibility='related',updated_at=now()
 where target_type='handover' AND target=$1 AND visibility='operations'`,
        [h.id],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,'handover_submit','handover',$3,$4,null,$5,now())`,
        [
          randomUUID(),
          i.principal,
          h.id,
          JSON.stringify({ digest, evidence: files.length }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: h.id,
        version: h.version + 1,
        state: 'pending',
        correlation: i.correlation,
        related: [h.custody, h.job],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
