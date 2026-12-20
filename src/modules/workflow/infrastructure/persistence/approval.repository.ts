import { createHash, randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, Stop, stopping } from '../../../../shared/idempotency'
import type { ApprovalOutcome, ApprovalReach, ApprovalPort } from '../../application/ports/approval.port'
import { APPROVAL_TARGETS, SENSITIVE_ACTIONS } from '../../domain/rules/approval.rules'
import { capacityOf } from './capacity.repository'

type Refusal = Exclude<ApprovalOutcome['outcome'], 'done' | 'replay'>
const stop = (outcome: Refusal) => new Stop<ApprovalOutcome>({ outcome } as ApprovalOutcome)
const T = (c: string) => `to_char(a.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `a.id,a.version,a.target_type,a.target,a.revision,a.action,a.department,a.voter,a.capacity,a.decision,a.reason,${T('voted_at')} voted_at,${T('created_at')} created_at,${T('updated_at')} updated_at`
// $1 all, $2 department, $3 own, $4 related, $5 caller's principal.
const REACH = `($1::boolean
 OR ($2::boolean AND a.department=(select department from staff where actor=$5))
 OR ($3::boolean AND a.voter=(select id from staff where actor=$5))
 OR ($4::boolean AND a.voter IN (select id from staff where manager=(select id from staff where actor=$5))))`
const args = (r: ApprovalReach, self: string) => [r.all, r.department, r.own, r.related, self]
const shape = (r: Record<string, unknown>) => {
  if (r.reason === null) delete r.reason
  return r as never
}

export class ApprovalRepository implements ApprovalPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<ApprovalPort['list']>[0],
    f: Parameters<ApprovalPort['list']>[1],
    self: string,
    r: ApprovalReach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from approval a where ${REACH}
 AND ($6::uuid IS NULL OR a.department=$6) AND ($7::uuid IS NULL OR a.voter=$7)
 AND ($8::timestamptz IS NULL OR a.updated_at>$8)
 AND ($9::timestamptz IS NULL OR (a.updated_at,a.id)>($9,$10::uuid))
 ORDER BY a.updated_at,a.id LIMIT $11`,
      [
        ...args(r, self),
        f.department ?? null,
        f.voter ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, r: ApprovalReach) {
    const row = (
      await this.db.query(`select ${COLS} from approval a where a.id=$6 AND ${REACH}`, [
        ...args(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  vote(i: Parameters<ApprovalPort['vote']>[0]) {
    return stopping<ApprovalOutcome>(this.db, async (m) => {
      const v = i.value
      const receipt = (state: string): Receipt => ({
        id: i.id,
        version: 1,
        state,
        correlation: i.correlation,
      })
      await claimKey<Receipt>(
        m,
        'post_approvals',
        i.key,
        i.requestHash,
        receipt(v.decision === 'approve' ? 'approved' : 'rejected'),
      )
      const me = (
        await m.query(`select s.id,s.department from staff s where s.actor=$1 AND s.active`, [i.actor])
      )[0]
      if (!me) throw stop('no_capacity')
      // The record is held while the vote is written, so its revision cannot move underneath.
      const table = APPROVAL_TARGETS[v.target_type]
      const t = (await m.query(`select version from ${table} where id=$1 for share`, [v.target]))[0]
      if (!t) throw stop('unknown_target')
      if (t.version !== v.revision) throw stop('stale_revision')
      // Capacity comes from the voter's active roles, never from the request.
      const found = await capacityOf(m, me)
      if (found === null) throw stop('no_capacity')
      if (found === 'many') throw stop('two_capacities')
      const { capacity, department } = found
      if (SENSITIVE_ACTIONS.includes(v.action) && !['manager', 'acting', 'super'].includes(capacity))
        throw stop('capacity_not_allowed')
      // Work held by the voter is decided by someone else.
      if (v.target_type === 'task') {
        const own = (await m.query(`select 1 from task where id=$1 AND owner=$2`, [v.target, me.id]))[0]
        if (own) throw stop('own_work')
      }
      // One vote per voter on a record, revision and action. The lock closes the gap between check and insert.
      const lock = createHash('sha256')
        .update([v.target_type, v.target, v.revision, v.action, me.id].join('|'))
        .digest('hex')
      await m.query(`select pg_advisory_xact_lock(hashtext($1))`, [lock])
      if (
        (
          await m.query(
            `select 1 from approval where target_type=$1 AND target=$2 AND revision=$3 AND action=$4 AND voter=$5`,
            [v.target_type, v.target, v.revision, v.action, me.id],
          )
        )[0]
      )
        throw stop('already_voted')
      await m.query(
        `insert into approval(id,target_type,target,revision,action,department,voter,capacity,decision,reason,voted_at)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now())`,
        [
          i.id,
          v.target_type,
          v.target,
          v.revision,
          v.action,
          department,
          me.id,
          capacity,
          v.decision,
          v.reason ?? null,
        ],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,'approval_vote',$3,$4,$5,$6,$7,now())`,
        [
          randomUUID(),
          i.actor,
          v.target_type,
          v.target,
          JSON.stringify({
            approval: i.id,
            action: v.action,
            revision: v.revision,
            decision: v.decision,
            capacity,
          }),
          v.reason ?? null,
          i.correlation,
        ],
      )
      return { outcome: 'done', receipt: receipt(v.decision === 'approve' ? 'approved' : 'rejected') }
    })
  }
}
