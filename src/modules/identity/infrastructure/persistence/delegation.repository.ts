import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { DelegationOutcome, Delegations } from '../../application/ports/delegation.port'
import type { Receipt } from '../../../../shared/receipt'
import type { Delegation } from '../../domain/rules/delegation.rules'
import { claimKey, Stop, stopping } from '../../../../shared/idempotency'

const stop = (outcome: Exclude<DelegationOutcome['outcome'], 'done' | 'replay'>) =>
  new Stop<DelegationOutcome>({ outcome } as DelegationOutcome)
const ts = (c: string) => `to_char(d.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `d.id,d.version,d.department,d.manager,d.delegate,${ts('starts')} starts,${ts('ends')} ends,d.reason,
 ${ts('created_at')} created_at,${ts('updated_at')} updated_at`
// $1 all, $2 same department as the caller, $3 caller gives or holds it, $4 caller's principal.
const REACH = `($1::boolean OR ($2::boolean AND d.department=(select department from staff where actor=$4))
 OR ($3::boolean AND (select id from staff where actor=$4) IN (d.manager,d.delegate)))`

export class PostgresDelegations implements Delegations {
  constructor(private readonly db: DataSource) {}
  list(
    p: Parameters<Delegations['list']>[0],
    f: Parameters<Delegations['list']>[1],
    self: string,
    r: Parameters<Delegations['list']>[3],
  ) {
    return this.db.query(
      `select ${COLS},${ts('updated_at')} mark from delegation d where ${REACH}
 AND ($5::uuid IS NULL OR d.department=$5) AND ($6::uuid IS NULL OR d.manager=$6) AND ($7::uuid IS NULL OR d.delegate=$7)
 AND ($8::timestamptz IS NULL OR d.updated_at>$8)
 AND ($9::timestamptz IS NULL OR (d.updated_at,d.id)>($9,$10::uuid))
 ORDER BY d.updated_at,d.id LIMIT $11`,
      [
        r.all,
        r.department,
        r.own,
        self,
        f.department ?? null,
        f.manager ?? null,
        f.delegate ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
  }
  async find(
    id: string,
    self: string,
    r: Parameters<Delegations['find']>[2],
  ): Promise<Delegation | null> {
    return (
      (
        await this.db.query(`select ${COLS} from delegation d where d.id=$5 AND ${REACH}`, [
          r.all,
          r.department,
          r.own,
          self,
          id,
        ])
      )[0] ?? null
    )
  }
  create(i: Parameters<Delegations['create']>[0]) {
    return stopping<DelegationOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, 'post_delegations', i.key, i.requestHash, i.receipt)
      const v = i.value
      if (!(await m.query(`select 1 from department where id=$1 AND active`, [v.department]))[0])
        throw stop('unknown_department')
      const mgr = (await m.query(`select department from staff where id=$1 AND active`, [v.manager]))[0]
      if (!mgr) throw stop('unknown_manager')
      if (mgr.department !== v.department) throw stop('manager_elsewhere')
      if (!(await m.query(`select 1 from staff where id=$1 AND active`, [v.delegate]))[0])
        throw stop('unknown_delegate')
      // Two acting managers for one manager at once would be ambiguous, so periods may not overlap.
      await m.query(`select pg_advisory_xact_lock(hashtext('post_delegations'))`)
      if (
        (
          await m.query(
            `select 1 from delegation where department=$1 AND manager=$2 AND starts<$4 AND ends>$3 limit 1`,
            [v.department, v.manager, v.starts, v.ends],
          )
        )[0]
      )
        throw stop('overlap')
      await m.query(
        `insert into delegation(id,department,manager,delegate,starts,ends,reason) values($1,$2,$3,$4,$5,$6,$7)`,
        [i.id, v.department, v.manager, v.delegate, v.starts, v.ends, v.reason],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,'delegation_create','delegation',$3,$4,$5,$6,now())`,
        [
          randomUUID(),
          i.actor,
          i.id,
          JSON.stringify({
            department: v.department,
            manager: v.manager,
            delegate: v.delegate,
            starts: v.starts,
            ends: v.ends,
          }),
          v.reason,
          i.correlation,
        ],
      )
      return { outcome: 'done', receipt: i.receipt }
    })
  }
}
