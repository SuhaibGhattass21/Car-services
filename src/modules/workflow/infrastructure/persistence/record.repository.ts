import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { RecordOutcome, RecordPort } from '../../application/ports/record.port'

type Refusal = Exclude<RecordOutcome['outcome'], 'done' | 'replay'>
const stop = (outcome: Refusal) => new Stop<RecordOutcome>({ outcome } as RecordOutcome)
const OPEN = `('queued','claimed','submitted','returned')`
// Live references that would be left pointing at an archived record. Past history is not a reference.
const BLOCKERS: Record<string, string> = {
  department: `exists(select 1 from staff where department=$1 AND active)
 OR exists(select 1 from role where department=$1 AND active)
 OR exists(select 1 from task where department=$1 AND state IN ${OPEN})
 OR exists(select 1 from delegation where department=$1 AND (ends IS NULL OR ends>now()))`,
  role: `exists(select 1 from staff_role sr join staff s ON s.id=sr.staff where sr.role=$1 AND s.active AND (sr.ends IS NULL OR sr.ends>now()))
 OR exists(select 1 from task where role=$1 AND state IN ${OPEN})`,
  lookup: `exists(select 1 from lookup where parent=$1 AND active)
 OR exists(select 1 from service where category=$1 AND active)
 OR exists(select 1 from eligibility e join service s ON s.id=e.service where (e.make=$1 OR e.model=$1) AND s.active)
 OR exists(select 1 from bundle_item b join service s ON s.id=b.service where b.bundle=$1 AND s.active)
 OR exists(select 1 from compatibility where make=$1 OR model=$1 OR category=$1)`,
}
const TABLES: Record<string, string> = {
  department: 'department',
  role: 'role',
  lookup: 'lookup',
  staff: 'staff',
}
// $2 all, $3 department, $4 own, $5 related, $6 caller's principal. The staff row is aliased r.
const REACH = `($2::boolean
 OR ($3::boolean AND r.department=(select department from staff where actor=$6))
 OR ($4::boolean AND r.actor=$6)
 OR ($5::boolean AND r.manager=(select id from staff where actor=$6)))`

export class RecordRepository implements RecordPort {
  constructor(private readonly db: DataSource) {}
  archive(i: Parameters<RecordPort['archive']>[0]) {
    const scope = 'post_records_id_archive'
    return stopping<RecordOutcome>(this.db, async (m) => {
      const table = TABLES[i.value.target_type]
      const row = (
        await m.query(`select version,active from ${table} where id=$1 for update`, [i.id])
      )[0]
      if (!row) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (row.version !== i.version) throw stop('stale')
      if (!row.active) throw stop('invalid_state')
      if ((await m.query(`select (${BLOCKERS[i.value.target_type]}) b`, [i.id]))[0].b)
        throw stop('in_use')
      const [upd] = (await m.query(
        `update ${table} set active=false,updated_at=now(),version=version+1 where id=$1 returning version`,
        [i.id],
      )) as [{ version: number }[], number]
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,reason,correlation,occurred)
 values($1,$2,'record_archive',$3,$4,'{"active":true}','{"active":false}',$5,$6,now())`,
        [randomUUID(), i.actor, i.value.target_type, i.id, i.value.reason, i.correlation],
      )
      const receipt: Receipt = {
        id: i.id,
        version: upd[0].version,
        state: 'archived',
        correlation: i.correlation,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  metadata(i: Parameters<RecordPort['metadata']>[0]) {
    const scope = 'patch_records_id_metadata'
    return stopping<RecordOutcome>(this.db, async (m) => {
      const t = i.value.target_type,
        table = TABLES[t]
      // Staff are reached by department, report line or themselves. Other records were checked as organization-wide.
      const row = (
        await m.query(
          t === 'staff'
            ? `select r.* from staff r where r.id=$1 AND ${REACH} for update of r`
            : `select r.* from ${table} r where r.id=$1 AND $2::boolean for update of r`,
          [i.id, i.reach.all, i.reach.department, i.reach.own, i.reach.related, i.actor].slice(
            0,
            t === 'staff' ? 6 : 2,
          ),
        )
      )[0]
      if (!row) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (row.version !== i.version) throw stop('stale')
      const cols = Object.keys(i.value.changes),
        before: Record<string, unknown> = {},
        after: Record<string, unknown> = {}
      for (const c of cols)
        if (row[c] !== i.value.changes[c]) {
          before[c] = row[c]
          after[c] = i.value.changes[c]
        }
      if (Object.keys(after).length === 0) throw stop('no_change')
      // Column names come from the allow-list in the domain, never from the request.
      const sets = Object.keys(after).map((c, n) => `${c}=$${n + 2}`)
      const [upd] = (await m.query(
        `update ${table} set ${sets.join(',')},updated_at=now(),version=version+1 where id=$1 returning version`,
        [i.id, ...Object.values(after)],
      )) as [{ version: number }[], number]
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,correlation,occurred)
 values($1,$2,'record_metadata',$3,$4,$5,$6,$7,now())`,
        [randomUUID(), i.actor, t, i.id, JSON.stringify(before), JSON.stringify(after), i.correlation],
      )
      const receipt: Receipt = {
        id: i.id,
        version: upd[0].version,
        state: 'updated',
        correlation: i.correlation,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
