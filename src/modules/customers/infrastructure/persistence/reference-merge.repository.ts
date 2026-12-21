import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  MergeOutcome,
  MergeRefusal,
  ReferenceMergePort,
} from '../../application/ports/reference-merge.port'

const stop = (outcome: MergeRefusal) => new Stop<MergeOutcome>({ outcome } as MergeOutcome)
const SCOPE = 'post_references_id_merge'
// Everything that points at a controlled value and can move with it. Money records are not on this list:
// they keep pointing at the retired value, so financial history is never rewritten.
const MOVES: [string, string][] = [
  ['vehicle', 'make'],
  ['vehicle', 'model'],
  ['vehicle', 'color'],
  ['service', 'category'],
  ['eligibility', 'make'],
  ['eligibility', 'model'],
  ['bundle_item', 'bundle'],
  ['compatibility', 'make'],
  ['compatibility', 'model'],
  ['compatibility', 'category'],
  ['lookup', 'parent'],
]

export class ReferenceMergeRepository implements ReferenceMergePort {
  constructor(private readonly db: DataSource) {}
  merge(i: Parameters<ReferenceMergePort['merge']>[0]) {
    const v = i.value
    return stopping<MergeOutcome>(this.db, async (m) => {
      // Both rows are locked in a fixed order so two merges cannot wait on each other.
      const rows = await m.query(
        `select id,version,family,parent,active from lookup where id=any($1) order by id for update`,
        [[i.id, v.survivor]],
      )
      const dup = rows.find((r: { id: string }) => r.id === i.id)
      if (!dup) throw stop('not_found')
      await claimKey<Receipt>(m, SCOPE, i.key, i.requestHash, null)
      if (dup.version !== i.version) throw stop('stale')
      if (i.id === v.survivor) throw stop('same')
      const keep = rows.find((r: { id: string }) => r.id === v.survivor)
      if (!keep) throw stop('not_found')
      if (dup.family !== v.family || keep.family !== v.family) throw stop('family')
      if ((dup.parent ?? null) !== (keep.parent ?? null)) throw stop('parent')
      if (!keep.active) throw stop('inactive')
      const moved: Record<string, number> = {}
      try {
        for (const [table, col] of MOVES) {
          const [done, n] = (await m.query(
            `update ${table} set ${col}=$2,updated_at=now(),version=version+1 where ${col}=$1`,
            [i.id, v.survivor],
          )) as [unknown, number]
          void done
          if (n > 0) moved[`${table}.${col}`] = n
        }
      } catch (e) {
        if ((e as { code?: string }).code === '23505') throw stop('unique')
        throw e
      }
      // The duplicate stays as a retired row, so old records that name it still resolve.
      const [upd] = (await m.query(
        `update lookup set active=false,updated_at=now(),version=version+1 where id=$1 returning version`,
        [i.id],
      )) as [{ version: number }[], number]
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'reference_merge','lookup',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.actor,
          i.id,
          JSON.stringify({ survivor: v.survivor, family: v.family, reason: v.reason, moved }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: i.id,
        version: upd[0].version,
        state: 'merged',
        correlation: i.correlation,
        related: [v.survivor],
      }
      await saveReceipt(m, SCOPE, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
