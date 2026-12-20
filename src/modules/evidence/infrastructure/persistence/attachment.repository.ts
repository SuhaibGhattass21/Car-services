import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  AttachmentOutcome,
  AttachmentReach,
  AttachmentPort,
} from '../../application/ports/attachment.port'

type Refusal = Exclude<AttachmentOutcome['outcome'], 'done' | 'replay'>
const stop = (outcome: Refusal) => new Stop<AttachmentOutcome>({ outcome } as AttachmentOutcome)
const T = (c: string) => `to_char(a.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `a.id,a.version,a.asset,a.target_type,a.target,a.purpose,a.visibility,${T('created_at')} created_at,${T('updated_at')} updated_at`
// What each attachment's record belongs to: its request, job and work order.
const CTX = `cross join lateral (select
 case a.target_type when 'request' then a.target
  when 'job' then (select request from job where id=a.target)
  when 'work_order' then (select j.request from work_order w join job j on j.id=w.job where w.id=a.target)
  else (select j.request from handover h join job j on j.id=h.job where h.id=a.target) end req,
 case a.target_type when 'request' then (select id from job where request=a.target limit 1)
  when 'job' then a.target
  when 'work_order' then (select job from work_order where id=a.target)
  else (select job from handover where id=a.target) end job,
 case when a.target_type='work_order' then a.target end work) c`
const LINK = `((t.request IS NOT NULL AND t.request=c.req) OR (t.job IS NOT NULL AND t.job=c.job) OR (t.work IS NOT NULL AND t.work=c.work))`
export const FROM = `attachment a join asset s on s.id=a.asset ${CTX} left join staff me on me.actor=$1`
// $1 caller's principal, $2 customer, $3 all, $4 department, $5 assigned.
// The uploader and organization scope see everything. Visibility widens reach step by step.
export const VISIBLE = `($3::boolean OR s.owner=$1
 OR ($2::boolean AND a.visibility='customer' AND exists(select 1 from request r join customer u on u.id=r.owner where r.id=c.req AND u.actor=$1))
 OR (NOT $2::boolean AND $5::boolean AND a.visibility IN ('related','operations','customer') AND exists(select 1 from task t where t.owner=me.id AND ${LINK}))
 OR (NOT $2::boolean AND $4::boolean AND a.visibility IN ('operations','customer') AND exists(select 1 from task t where t.department=me.department AND ${LINK})))`
export const args = (x: AttachmentReach, self: string) => [
  self,
  x.customer,
  x.all,
  x.department,
  x.assigned,
]

/** Resolves a record to its request, job and work order. Null when it does not exist. */
async function contextOf(m: EntityManager, type: string, id: string) {
  const row = (
    await m.query(
      `select case $1::text when 'request' then r.id when 'job' then j.request when 'work_order' then wj.request else hj.request end req,
 case $1::text when 'request' then (select id from job where request=r.id limit 1) when 'job' then j.id when 'work_order' then w.job else h.job end job,
 w.id work
 from (select 1) x
 left join request r ON $1='request' AND r.id=$2
 left join job j ON $1='job' AND j.id=$2
 left join work_order w ON $1='work_order' AND w.id=$2
 left join job wj ON wj.id=w.job
 left join handover h ON $1='handover' AND h.id=$2
 left join job hj ON hj.id=h.job`,
      [type, id],
    )
  )[0]
  return row?.req ? (row as { req: string; job: string | null; work: string | null }) : null
}

export class AttachmentRepository implements AttachmentPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<AttachmentPort['list']>[0],
    f: Parameters<AttachmentPort['list']>[1],
    self: string,
    x: AttachmentReach,
  ) {
    return this.db.query(
      `select ${COLS},${T('updated_at')} mark from ${FROM} where ${VISIBLE}
 AND ($6::uuid IS NULL OR a.asset=$6)
 AND ($7::timestamptz IS NULL OR a.updated_at>$7)
 AND ($8::timestamptz IS NULL OR (a.updated_at,a.id)>($8,$9::uuid))
 ORDER BY a.updated_at,a.id LIMIT $10`,
      [
        ...args(x, self),
        f.asset ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
  }
  async find(id: string, self: string, x: AttachmentReach) {
    return (
      (
        await this.db.query(`select ${COLS} from ${FROM} where a.id=$6 AND ${VISIBLE}`, [
          ...args(x, self),
          id,
        ])
      )[0] ?? null
    )
  }
  create(i: Parameters<AttachmentPort['create']>[0]) {
    const scope = 'post_attachments'
    return stopping<AttachmentOutcome>(this.db, async (m) => {
      const v = i.value
      const c = await contextOf(m, v.target_type, v.target)
      if (!c) throw stop('not_found')
      // Reach to the record decides if it exists for this caller.
      if (i.reach.customer) {
        // Customers attach to their own request or job. Work orders and handovers are staff records.
        if (v.target_type === 'work_order' || v.target_type === 'handover') throw stop('not_found')
        const own = await m.query(
          `select 1 from request r join customer u on u.id=r.owner where r.id=$1 AND u.actor=$2`,
          [c.req, i.actor],
        )
        if (!own[0]) throw stop('not_found')
      } else if (!i.reach.all) {
        const linked = await m.query(
          `select 1 from task t, staff s where s.actor=$1
 AND (($2::boolean AND t.owner=s.id) OR ($3::boolean AND t.department=s.department))
 AND ((t.request IS NOT NULL AND t.request=$4) OR (t.job IS NOT NULL AND t.job=$5) OR (t.work IS NOT NULL AND t.work=$6))
 limit 1`,
          [i.actor, i.reach.assigned, i.reach.department, c.req, c.job, c.work],
        )
        if (!linked[0]) throw stop('not_found')
      }
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, i.receipt)
      // The file must be clean and uploaded by the caller.
      if (
        !(
          await m.query(`select 1 from asset where id=$1 AND owner=$2 AND state='clean'`, [
            v.asset,
            i.actor,
          ])
        )[0]
      )
        throw stop('bad_asset')
      await m.query(`select pg_advisory_xact_lock(hashtext('post_attachments'))`)
      if (
        (
          await m.query(
            `select 1 from attachment where asset=$1 AND target_type=$2 AND target=$3 AND purpose=$4`,
            [v.asset, v.target_type, v.target, v.purpose],
          )
        )[0]
      )
        throw stop('duplicate')
      await m.query(
        `insert into attachment(id,asset,target_type,target,purpose,visibility) values($1,$2,$3,$4,$5,$6)`,
        [i.id, v.asset, v.target_type, v.target, v.purpose, v.visibility],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'attachment_create','attachment',$3,$4,$5,now())`,
        [randomUUID(), i.actor, i.id, JSON.stringify(v), i.correlation],
      )
      await saveReceipt(m, scope, i.key, i.receipt)
      return { outcome: 'done', receipt: i.receipt }
    })
  }
}
