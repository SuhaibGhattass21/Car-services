import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { ClaimDone, ClaimPort } from '../../application/ports/claim.port'
import type { ClaimRecord } from '../../domain/rules/claim.rules'
import { JOB_RULE, reachArgs } from './qc-reach.repository'

const stop = (outcome: string) => new Stop<ClaimDone>({ outcome })
const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `c.id,c.version,c.support,c.coverage,c.issue,c.reviewer,c.eligibility,c.decision,c.corrective_job,c.resolution,
 ${T('c.created_at')} created_at,${T('c.updated_at')} updated_at`
/** $1 all, $2 department, $3 assigned, $4 caller. A claim is reached through its support case. */
export const CASE_RULE = `($1::boolean OR s.owner=(select id from staff where actor=$4)
 OR ($2::boolean AND s.owner in (select id from staff where department=(select department from staff where actor=$4)))
 OR exists(select 1 from job j where j.id=s.job AND ${JOB_RULE}))`
const REACH = `exists(select 1 from support_case s where s.id=c.support AND ${CASE_RULE})`
const shape = (x: Record<string, unknown>) => {
  for (const k of Object.keys(x)) if (x[k] === null) delete x[k]
  return x as unknown as ClaimRecord
}

export class ClaimRepository implements ClaimPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<ClaimPort['list']>[0],
    f: Parameters<ClaimPort['list']>[1],
    self: string,
    r: Parameters<ClaimPort['list']>[3],
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('c.updated_at')} mark from claim c where ${REACH}
 AND ($5::uuid IS NULL OR c.support=$5) AND ($6::uuid IS NULL OR c.coverage=$6)
 AND ($7::uuid IS NULL OR c.reviewer=$7) AND ($8::uuid IS NULL OR c.corrective_job=$8)
 AND ($9::timestamptz IS NULL OR c.updated_at>$9)
 AND ($10::timestamptz IS NULL OR (c.updated_at,c.id)>($10,$11::uuid))
 ORDER BY c.updated_at,c.id LIMIT $12`,
      [
        ...reachArgs(r, self),
        f.support ?? null,
        f.coverage ?? null,
        f.reviewer ?? null,
        f.corrective_job ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map((x: Record<string, unknown>) => ({ ...shape(x), mark: x.mark as string }))
  }
  async find(id: string, self: string, r: Parameters<ClaimPort['find']>[2]) {
    const row = (
      await this.db.query(`select ${COLS} from claim c where c.id=$5 AND ${REACH}`, [
        ...reachArgs(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  private async audit(
    m: EntityManager,
    i: { principal: string; correlation: string },
    action: string,
    target: string,
    before: unknown,
    after: unknown,
  ) {
    await m.query(
      `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,correlation,occurred)
 values($1,$2,$3,'claim',$4,$5,$6,$7,now())`,
      [
        randomUUID(),
        i.principal,
        action,
        target,
        JSON.stringify(before),
        JSON.stringify(after),
        i.correlation,
      ],
    )
  }
  create(i: Parameters<ClaimPort['create']>[0]) {
    const scope = 'post_claims',
      v = i.value
    return stopping<ClaimDone>(this.db, async (m) => {
      const c = (
        await m.query(
          `select s.id,s.state,s.job from support_case s where s.id=$5 AND ${CASE_RULE} for update of s`,
          [...reachArgs(i.reach, i.principal), v.support],
        )
      )[0]
      if (!c) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (c.state === 'closed') throw stop('case_closed')
      if ((await m.query('select 1 from claim where support=$1', [c.id])).length) throw stop('duplicate')
      if (v.coverage) {
        // Coverage must be recorded terms on a line of the same job as the case.
        const w = await m.query(
          `select 1 from warranty w join quote_line l on l.id=w.line join quotation q on q.id=l.quote
 where w.id=$1 AND q.job=$2`,
          [v.coverage, c.job],
        )
        if (!w.length) throw stop('coverage_mismatch')
      }
      await m.query(
        `insert into claim(id,support,coverage,issue,decision) values($1,$2,$3,$4,'pending')`,
        [i.id, c.id, v.coverage ?? null, v.issue],
      )
      await this.audit(m, i, 'claim_create', i.id, null, { support: c.id, coverage: v.coverage ?? null })
      const receipt: Receipt = {
        id: i.id,
        version: 1,
        state: 'pending',
        correlation: i.correlation,
        related: [c.id],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  private locked(
    m: EntityManager,
    id: string,
    i: { reach: Parameters<ClaimPort['find']>[2]; principal: string },
  ) {
    return m
      .query(
        `select c.id,c.version,c.decision,c.reviewer,c.coverage,c.support from claim c
 where c.id=$5 AND ${REACH} for update of c`,
        [...reachArgs(i.reach, i.principal), id],
      )
      .then(
        (r: Record<string, unknown>[]) =>
          r[0] as
            | {
                id: string
                version: number
                decision: string
                reviewer: string | null
                coverage: string | null
                support: string
              }
            | undefined,
      )
  }
  review(i: Parameters<ClaimPort['review']>[0]) {
    const scope = 'post_claims_id_review'
    return stopping<ClaimDone>(this.db, async (m) => {
      const c = await this.locked(m, i.id, i)
      if (!c) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (c.version !== i.version) throw stop('stale')
      if (c.decision !== 'pending') throw stop('not_pending')
      const me = (await m.query(`select id from staff where actor=$1 AND active`, [i.principal]))[0]
      if (!me) throw stop('not_staff')
      await m.query(
        `update claim set reviewer=$2,eligibility=$3,version=version+1,updated_at=now() where id=$1`,
        [c.id, me.id, i.value.eligibility],
      )
      await this.audit(m, i, 'claim_review', c.id, { reviewer: c.reviewer }, { reviewer: me.id })
      const receipt: Receipt = {
        id: c.id,
        version: c.version + 1,
        state: 'pending',
        correlation: i.correlation,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  decide(i: Parameters<ClaimPort['decide']>[0]) {
    const scope = 'post_claims_id_decide',
      v = i.value
    return stopping<ClaimDone>(this.db, async (m) => {
      const c = await this.locked(m, i.id, i)
      if (!c) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (c.version !== i.version) throw stop('stale')
      if (c.decision !== 'pending') throw stop('not_pending')
      if (!c.reviewer) throw stop('not_reviewed')
      if (v.decision === 'accept') {
        // Eligibility comes only from recorded provider terms that cover today.
        if (!c.coverage) throw stop('no_coverage')
        const w = await m.query(
          `select 1 from warranty where id=$1 AND (starts IS NULL OR starts<=now()) AND (ends IS NULL OR ends>=now())`,
          [c.coverage],
        )
        if (!w.length) throw stop('outside_terms')
      }
      if (v.corrective_job) {
        const j = await m.query(
          `select 1 from job j where j.id=$1 AND j.vehicle=(select j2.vehicle from support_case s join job j2 on j2.id=s.job where s.id=$2)`,
          [v.corrective_job, c.support],
        )
        if (!j.length) throw stop('invalid_job')
      }
      const decision = v.decision === 'accept' ? 'accepted' : 'rejected'
      await m.query(
        `update claim set decision=$2,eligibility=$3,resolution=$4,corrective_job=$5,version=version+1,updated_at=now() where id=$1`,
        [c.id, decision, v.eligibility, v.resolution, v.corrective_job ?? null],
      )
      await this.audit(
        m,
        i,
        'claim_decide',
        c.id,
        { decision: 'pending' },
        {
          decision,
          corrective_job: v.corrective_job ?? null,
        },
      )
      const receipt: Receipt = {
        id: c.id,
        version: c.version + 1,
        state: decision,
        correlation: i.correlation,
        related: v.corrective_job ? [v.corrective_job] : undefined,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
