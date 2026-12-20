import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  ExceptionOutcome,
  ExceptionReach,
  ExceptionRecordPort,
} from '../../application/ports/exception-record.port'
import { APPROVAL_TARGETS, SENSITIVE_ACTIONS } from '../../domain/rules/approval.rules'
import { MANAGER_ACTIONS } from '../../domain/rules/exception-record.rules'

type Refusal = Exclude<ExceptionOutcome['outcome'], 'done' | 'replay'>
const stop = (outcome: Refusal) => new Stop<ExceptionOutcome>({ outcome } as ExceptionOutcome)
const T = (c: string) => `to_char(e.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `e.id,e.version,e.target_type,e.target,e.revision,e.action,e.requester,e.reason,e.evidence,e.state,${T('created_at')} created_at,${T('updated_at')} updated_at`
const FROM = `exception_record e join staff r on r.id=e.requester`
// $1 all, $2 department, $3 own, $4 related, $5 caller's principal.
const REACH = `($1::boolean
 OR ($2::boolean AND r.department=(select department from staff where actor=$5))
 OR ($3::boolean AND r.actor=$5)
 OR ($4::boolean AND r.manager=(select id from staff where actor=$5)))`
const args = (x: ExceptionReach, self: string) => [x.all, x.department, x.own, x.related, self]
const shape = (r: Record<string, unknown>) => {
  if (r.evidence === null) delete r.evidence
  return r as never
}

export class ExceptionRecordRepository implements ExceptionRecordPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<ExceptionRecordPort['list']>[0],
    f: Parameters<ExceptionRecordPort['list']>[1],
    self: string,
    x: ExceptionReach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from ${FROM} where ${REACH}
 AND ($6::uuid IS NULL OR e.requester=$6) AND ($7::uuid IS NULL OR e.evidence=$7) AND ($8::text IS NULL OR e.state=$8)
 AND ($9::timestamptz IS NULL OR e.updated_at>$9)
 AND ($10::timestamptz IS NULL OR (e.updated_at,e.id)>($10,$11::uuid))
 ORDER BY e.updated_at,e.id LIMIT $12`,
      [
        ...args(x, self),
        f.requester ?? null,
        f.evidence ?? null,
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, x: ExceptionReach) {
    const row = (
      await this.db.query(`select ${COLS} from ${FROM} where e.id=$6 AND ${REACH}`, [
        ...args(x, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  create(i: Parameters<ExceptionRecordPort['create']>[0]) {
    return stopping<ExceptionOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, 'post_exception_records', i.key, i.requestHash, i.receipt)
      const v = i.value
      const me = (await m.query(`select id from staff where actor=$1 AND active`, [i.actor]))[0]
      if (!me) throw stop('not_found')
      const t = (
        await m.query(`select version from ${APPROVAL_TARGETS[v.target_type]} where id=$1 for share`, [
          v.target,
        ])
      )[0]
      if (!t) throw stop('unknown_target')
      if (t.version !== v.revision) throw stop('stale_revision')
      // Evidence is a clean file the requester owns.
      if (
        v.evidence &&
        !(
          await m.query(`select 1 from asset where id=$1 AND owner=$2 AND state='clean'`, [
            v.evidence,
            i.actor,
          ])
        )[0]
      )
        throw stop('bad_evidence')
      await m.query(`select pg_advisory_xact_lock(hashtext('post_exception_records'))`)
      if (
        (
          await m.query(
            `select 1 from exception_record where target_type=$1 AND target=$2 AND revision=$3 AND action=$4 AND state='pending'`,
            [v.target_type, v.target, v.revision, v.action],
          )
        )[0]
      )
        throw stop('duplicate')
      await m.query(
        `insert into exception_record(id,target_type,target,revision,action,requester,reason,evidence,state)
 values($1,$2,$3,$4,$5,$6,$7,$8,'pending')`,
        [i.id, v.target_type, v.target, v.revision, v.action, me.id, v.reason, v.evidence ?? null],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,'exception_create','exception_record',$3,$4,$5,$6,now())`,
        [randomUUID(), i.actor, i.id, JSON.stringify(v), v.reason, i.correlation],
      )
      return { outcome: 'done', receipt: i.receipt }
    })
  }
  apply(i: Parameters<ExceptionRecordPort['apply']>[0]) {
    const scope = 'post_exception_records_id_apply'
    return stopping<ExceptionOutcome>(this.db, async (m) => {
      const e = (await m.query(`select * from exception_record where id=$1 for update`, [i.id]))[0]
      if (!e) throw stop('not_found')
      const req = (await m.query(`select actor,department from staff where id=$1`, [e.requester]))[0]
      const seen = (
        await m.query(
          `select 1 from staff r where r.id=$6 AND ${REACH.replace(/r\.actor=\$5/, 'r.actor=$5')}`,
          [...args(i.reach, i.actor), e.requester],
        )
      )[0]
      if (!seen) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (e.version !== i.version) throw stop('stale')
      if (e.state !== 'pending') throw stop('invalid_state')
      if (req.actor === i.actor) throw stop('self_apply')
      // The exact action is rechecked: the record must still be at the revision that was asked about.
      const t = (
        await m.query(`select version from ${APPROVAL_TARGETS[e.target_type]} where id=$1 for share`, [
          e.target,
        ])
      )[0]
      if (!t || t.version !== e.revision) throw stop('stale_revision')
      // Votes by the requester do not count: approval must be independent.
      const votes = (await m.query(
        `select decision,capacity,department from approval
 where target_type=$1 AND target=$2 AND revision=$3 AND action=$4 AND voter<>$5`,
        [e.target_type, e.target, e.revision, e.action, e.requester],
      )) as { decision: string; capacity: string; department: string }[]
      const yes = votes.filter((v) => v.decision === 'approve')
      // The relevant manager is a manager, or an acting one, of the requester's own department.
      const manager = yes.some(
        (v) => (v.capacity === 'manager' || v.capacity === 'acting') && v.department === req.department,
      )
      const superAdmin = yes.some((v) => v.capacity === 'super')
      const refused = votes.some((v) => v.decision === 'reject')
      let to: 'applied' | 'rejected'
      if (refused) to = 'rejected'
      else {
        const enough = SENSITIVE_ACTIONS.includes(e.action)
          ? manager && superAdmin
          : MANAGER_ACTIONS.includes(e.action)
            ? manager
            : yes.length > 0
        if (!enough) throw stop('votes_missing')
        to = 'applied'
      }
      const [upd] = (await m.query(
        `update exception_record set state=$2,updated_at=now(),version=version+1 where id=$1 returning version,state`,
        [i.id, to],
      )) as [{ version: number; state: string }[], number]
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,correlation,occurred)
 values($1,$2,$3,'exception_record',$4,$5,$6,$7,now())`,
        [
          randomUUID(),
          i.actor,
          to === 'applied' ? 'exception_apply' : 'exception_reject',
          i.id,
          JSON.stringify({ state: 'pending' }),
          JSON.stringify({ state: to, votes: votes.length }),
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
