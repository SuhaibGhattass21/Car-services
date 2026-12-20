import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { PolicyOutcome, PolicyPort } from '../../application/ports/policy.port'
import { isPrice } from '../../domain/rules/policy.rules'

const stop = (outcome: Exclude<PolicyOutcome['outcome'], 'done' | 'replay'>) =>
  new Stop<PolicyOutcome>({ outcome } as PolicyOutcome)
const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `id,version,family,scope,revision,"values",${T('effective_at')} effective_at,approved_by,state,${T('created_at')} created_at,${T('updated_at')} updated_at`
const shape = (r: Record<string, unknown>) => {
  for (const k of ['effective_at', 'approved_by']) if (r[k] === null) delete r[k]
  return r as never
}

export class PolicyRepository implements PolicyPort {
  constructor(private readonly db: DataSource) {}
  async list(p: Parameters<PolicyPort['list']>[0], f: Parameters<PolicyPort['list']>[1]) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from policy
 where ($1::uuid IS NULL OR approved_by=$1) AND ($2::text IS NULL OR state=$2)
 AND ($3::timestamptz IS NULL OR updated_at>$3)
 AND ($4::timestamptz IS NULL OR (updated_at,id)>($4,$5::uuid))
 ORDER BY updated_at,id LIMIT $6`,
      [
        f.approved_by ?? null,
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string) {
    const r = (await this.db.query(`select ${COLS} from policy where id=$1`, [id]))[0]
    return r ? shape(r) : null
  }
  create(i: Parameters<PolicyPort['create']>[0]) {
    return stopping<PolicyOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, 'post_policies', i.key, i.requestHash, i.receipt)
      const v = i.value
      // The table has no unique key on family, scope and revision, so the check is serialized here.
      await m.query(`select pg_advisory_xact_lock(hashtext('post_policies'))`)
      if (
        (
          await m.query(`select 1 from policy where family=$1 AND scope=$2 AND revision=$3`, [
            v.family,
            v.scope,
            v.revision,
          ])
        )[0]
      )
        throw stop('duplicate')
      await m.query(
        `insert into policy(id,family,scope,revision,"values",effective_at,state) values($1,$2,$3,$4,$5::jsonb,$6,'draft')`,
        [i.id, v.family, v.scope, v.revision, JSON.stringify(v.values), v.effective_at ?? null],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'policy_create','policy',$3,$4,$5,now())`,
        [randomUUID(), i.actor, i.id, JSON.stringify(v), i.correlation],
      )
      return { outcome: 'done', receipt: i.receipt }
    })
  }
  decide(i: Parameters<PolicyPort['decide']>[0]) {
    const scope = i.action === 'approve' ? 'post_policies_id_approve' : 'post_policies_id_retire'
    return stopping<PolicyOutcome>(this.db, async (m) => {
      const p = (await m.query(`select * from policy where id=$1 for update`, [i.id]))[0]
      if (!p) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (p.version !== i.version) throw stop('stale')
      const from = i.action === 'approve' ? ['draft'] : ['draft', 'approved']
      if (!from.includes(p.state)) throw stop('invalid_state')
      if (i.action === 'approve' && !isPrice(p.values)) throw stop('no_definition')
      const to = i.action === 'approve' ? 'approved' : 'retired'
      const [upd] = (await m.query(
        i.action === 'approve'
          ? `update policy set state='approved',approved_by=(select id from staff where actor=$2),
 effective_at=coalesce(effective_at,now()),updated_at=now(),version=version+1 where id=$1 returning version,state`
          : `update policy set state='retired',updated_at=now(),version=version+1 where id=$1 returning version,state`,
        i.action === 'approve' ? [i.id, i.actor] : [i.id],
      )) as [{ version: number; state: string }[], number]
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,reason,correlation,occurred)
 values($1,$2,$3,'policy',$4,$5,$6,$7,$8,now())`,
        [
          randomUUID(),
          i.actor,
          'policy_' + i.action,
          i.id,
          JSON.stringify({ state: p.state }),
          JSON.stringify({ state: to }),
          i.reason,
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: i.id,
        version: upd[0].version,
        state: upd[0].state,
        correlation: i.correlation,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
