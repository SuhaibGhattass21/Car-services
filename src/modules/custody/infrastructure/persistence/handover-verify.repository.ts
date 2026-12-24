import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  HandoverVerifyPort,
  VerifyHandoverOutcome,
  VerifyHandoverRefusal,
} from '../../application/ports/handover-verify.port'
import { handoverDigest } from '../../domain/rules/handover.rules'
import { releaseCheckOf, type ReleaseFacts } from '../../../quality/domain/rules/release-check.rules'
import { jobFacts } from '../../../quality/infrastructure/persistence/release-check.repository'
import { HANDOVER_REACH, PACKET_COLS } from './handover-reach.repository'

const stop = (outcome: VerifyHandoverRefusal) =>
  new Stop<VerifyHandoverOutcome>({ outcome } as VerifyHandoverOutcome)
const COVERING = `select 1 from exception_record where id=$1 AND state in ('approved','applied')`

export class HandoverVerifyRepository implements HandoverVerifyPort {
  constructor(private readonly db: DataSource) {}
  verify(i: Parameters<HandoverVerifyPort['verify']>[0]) {
    const scope = 'post_handovers_id_verify',
      v = i.value
    return stopping<VerifyHandoverOutcome>(this.db, async (m) => {
      const h = (
        await m.query(
          `select ${PACKET_COLS} from handover h where h.id=$6 AND ${HANDOVER_REACH} for update of h`,
          [i.reach.all, i.reach.department, i.reach.assigned, i.principal, false, i.id],
        )
      )[0]
      if (!h) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (h.version !== i.version) throw stop('stale')
      if (h.state !== 'pending') throw stop('not_pending')
      // The packet must still be what was sealed and signed.
      const files = (
        await m.query(`select asset from attachment where target_type='handover' AND target=$1`, [h.id])
      ).map((r: { asset: string }) => r.asset)
      if (handoverDigest(h, files) !== h.digest) throw stop('changed_packet')
      const reviewer = (await m.query(`select id from staff where actor=$1`, [i.principal]))[0]?.id
      let state = 'returned',
        exception: string | null = h.exception
      if (v.decision === 'approve') {
        if (v.exception) {
          if ((await m.query(COVERING, [v.exception])).length === 0) throw stop('invalid_exception')
          exception = v.exception
        }
        // An approved exception stands in for what is missing, and only for that.
        const excused = exception ? (await m.query(COVERING, [exception])).length > 0 : false
        const pin = Boolean(h.pin_at) && h.lat !== null
        if (!pin && !excused) throw stop('location_missing')
        const sigs = await m.query(
          `select signer,capacity from signature where handover=$1 AND digest=$2`,
          [h.id, h.digest],
        )
        if (sigs.some((s: { signer: string }) => s.signer === i.principal)) throw stop('verifier_signed')
        const side = (caps: string[]) =>
          new Set(
            sigs
              .filter((s: { capacity: string }) => caps.includes(s.capacity))
              .map((s: { signer: string }) => s.signer),
          )
        const customers = side(['customer', 'representative']),
          field = side(['field', 'custodian'])
        const separate = [...customers].some((c) => [...field].some((f) => f !== c))
        if (!separate && !excused) throw stop('signatures_missing')
        const c = (
          await m.query(`select id,state,vehicle from custody where id=$1 for update`, [h.custody])
        )[0]
        // A pickup brings the vehicle in. Everything else needs it held, and a return ends the chain.
        if (c.state === 'returned' || (h.kind === 'pickup') !== (c.state === 'pending'))
          throw stop('wrong_custody_state')
        // A return is the vehicle leaving: every live job on this custody must be clear to go (BR-DEL-02, BR-QAC-05).
        // This reads after the custody row is locked, so a job attached at the same moment is either seen here or
        // starts a new chain once this return has closed this one.
        if (h.kind === 'return') {
          const live = await m.query(
            `select j.id from job j where j.custody=$1 AND j.state IN ('confirmed','active','ready','released') order by j.id`,
            [c.id],
          )
          const facts: ReleaseFacts = { custody: c.state, jobs: [] }
          for (const j of live as { id: string }[]) facts.jobs.push(await jobFacts(m, j.id))
          if (!releaseCheckOf(facts).allowed) throw stop('release_blocked')
        }
        state = 'verified'
        await m.query(
          `update handover set state='verified',verifier=$2,verified_at=now(),exception=$3,version=version+1,updated_at=now() where id=$1`,
          [h.id, reviewer ?? null, exception],
        )
        if (h.kind === 'pickup')
          await m.query(
            `update custody set state='held',version=version+1,updated_at=now() where id=$1`,
            [c.id],
          )
        if (h.kind === 'return') {
          await m.query(
            `update custody set state='returned',returned=now(),version=version+1,updated_at=now() where id=$1`,
            [c.id],
          )
          // The vehicle is home, so its tracking sessions are over.
          await m.query(
            `update tracking set state='ended',ends=greatest(now(),starts),version=version+1,updated_at=now()
 where vehicle=$1 AND state<>'ended'`,
            [c.vehicle],
          )
        }
      } else
        await m.query(
          `update handover set state='returned',version=version+1,updated_at=now() where id=$1`,
          [h.id],
        )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,$3,'handover',$4,$5,$6,$7,now())`,
        [
          randomUUID(),
          i.principal,
          v.decision === 'approve' ? 'handover_verify' : 'handover_return',
          h.id,
          JSON.stringify({ decision: v.decision, exception }),
          v.reason ?? null,
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: h.id,
        version: h.version + 1,
        state,
        correlation: i.correlation,
        related: [h.custody, h.job],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
