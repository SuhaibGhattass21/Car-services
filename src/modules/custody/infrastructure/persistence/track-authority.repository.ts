import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  TrackAuthorityOutcome,
  TrackAuthorityPort,
  TrackAuthorityRefusal,
} from '../../application/ports/track-authority.port'

const stop = (outcome: TrackAuthorityRefusal) =>
  new Stop<TrackAuthorityOutcome>({ outcome } as TrackAuthorityOutcome)

export class TrackAuthorityRepository implements TrackAuthorityPort {
  constructor(private readonly db: DataSource) {}
  authorize(i: Parameters<TrackAuthorityPort['authorize']>[0]) {
    const scope = 'post_track_sources_id_authorize',
      v = i.value,
      table = v.kind === 'vehicle' ? 'vehicle' : 'fleet_unit',
      column = v.kind
    return stopping<TrackAuthorityOutcome>(this.db, async (m) => {
      const staff = (await m.query(`select id from staff where actor=$1`, [i.principal]))[0]
      if (!staff) throw stop('not_staff')
      // The target row is locked so two approvals of the same device cannot both pass the check below.
      const t = (await m.query(`select id from ${table} where id=$1 for update`, [i.target]))[0]
      if (!t) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (
        (
          await m.query(
            `select 1 from location_authority where ${column}=$1 AND device=$2 AND end_at IS NULL limit 1`,
            [t.id, v.device],
          )
        ).length > 0
      )
        throw stop('authority_exists')
      const id = randomUUID()
      await m.query(
        `insert into location_authority(id,${column},device,authority,authorized_by,start_at)
 values($1,$2,$3,$4,$5,now())`,
        [id, t.id, v.device, v.authority, staff.id],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,'track_authorize','location_authority',$3,$4,null,$5,now())`,
        [
          randomUUID(),
          i.principal,
          id,
          JSON.stringify({ kind: v.kind, target: t.id, device: v.device }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'authorized',
        correlation: i.correlation,
        related: [t.id],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
