import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { ReleaseExceptionPort, RespondDone } from '../../application/ports/release-exception.port'
import type { ReleaseExceptionRecord } from '../../domain/rules/release-exception.rules'
import { JOB_RULE, reachArgs } from './qc-reach.repository'

const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const REACH = `exists(select 1 from qc_report q join work_order w on w.id=q.work join job j on j.id=w.job
 where q.id=e.report AND ${JOB_RULE})`
const COLS = `e.id,e.version,e.report,e.findings,e.owner,e.state,
 ${T('e.created_at')} created_at,${T('e.updated_at')} updated_at,${T('e.accepted')} accepted`
const ME = `(select c.id from customer c join principal x on x.id=c.actor where x.id=$1 AND x.state='active')`
const stop = (outcome: string) => new Stop<RespondDone>({ outcome })
const shape = (x: Record<string, unknown>) => {
  for (const k of Object.keys(x)) if (x[k] === null) delete x[k]
  return x as unknown as ReleaseExceptionRecord
}

export class ReleaseExceptionRepository implements ReleaseExceptionPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<ReleaseExceptionPort['list']>[0],
    f: Parameters<ReleaseExceptionPort['list']>[1],
    self: string,
    r: Parameters<ReleaseExceptionPort['list']>[3],
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('e.updated_at')} mark from release_exception e where ${REACH}
 AND ($5::uuid IS NULL OR e.report=$5) AND ($6::uuid IS NULL OR e.owner=$6) AND ($7::text IS NULL OR e.state=$7)
 AND ($8::timestamptz IS NULL OR e.updated_at>$8)
 AND ($9::timestamptz IS NULL OR (e.updated_at,e.id)>($9,$10::uuid))
 ORDER BY e.updated_at,e.id LIMIT $11`,
      [
        ...reachArgs(r, self),
        f.report ?? null,
        f.owner ?? null,
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map((x: Record<string, unknown>) => ({ ...shape(x), mark: x.mark as string }))
  }
  async find(id: string, self: string, r: Parameters<ReleaseExceptionPort['find']>[2]) {
    const row = (
      await this.db.query(`select ${COLS} from release_exception e where e.id=$5 AND ${REACH}`, [
        ...reachArgs(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  async summary(id: string, principal: string) {
    const row = (
      await this.db.query(
        `select e.id,e.version,e.findings,e.state from release_exception e where e.id=$2 AND e.owner=${ME}`,
        [principal, id],
      )
    )[0]
    return row ?? null
  }
  respond(i: Parameters<ReleaseExceptionPort['respond']>[0]) {
    const scope = 'post_release_exceptions_id_respond'
    return stopping<RespondDone>(this.db, async (m) => {
      const e = (
        await m.query(
          `select e.id,e.version,e.state,e.report from release_exception e where e.id=$2 AND e.owner=${ME} for update of e`,
          [i.principal, i.id],
        )
      )[0]
      if (!e) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (e.state !== 'pending') throw stop('already_answered')
      const accept = i.value.decision === 'accept'
      if (accept) {
        // Only a disclosure that still describes the report can be accepted.
        const ok = await m.query(
          `select 1 from qc_report r where r.id=$1 AND r.result='conditional' AND NOT r.critical
 AND not exists(select 1 from work_order w where w.failed_qc=r.id)`,
          [e.report],
        )
        if (ok.length === 0) throw stop('not_acceptable')
      }
      const state = accept ? 'accepted' : 'declined'
      await m.query(
        `update release_exception set state=$2,accepted=$3,version=version+1,updated_at=now() where id=$1`,
        [e.id, state, accept ? new Date() : null],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,correlation,occurred)
 values($1,$2,'release_exception_respond','release_exception',$3,$4,$5,$6,now())`,
        [
          randomUUID(),
          i.principal,
          e.id,
          JSON.stringify({ state: e.state }),
          JSON.stringify({ state }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: e.id,
        version: e.version + 1,
        state,
        correlation: i.correlation,
        related: [e.report],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
