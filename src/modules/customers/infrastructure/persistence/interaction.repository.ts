import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  InteractionOutcome,
  InteractionReach,
  InteractionRefusal,
  InteractionPort,
} from '../../application/ports/interaction.port'
import { INTERACTION_SKEW_MINUTES } from '../../domain/rules/interaction.rules'

const stop = (outcome: InteractionRefusal) =>
  new Stop<InteractionOutcome>({ outcome } as InteractionOutcome)
const T = (c: string) => `to_char(i.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `i.id,i.version,i.customer,i.request,i.job,i.agent,i.channel,i.direction,i.summary,i.outcome,i.visibility,${T('occurred')} occurred,${T('follow_up')} follow_up,${T('completed')} completed,${T('created_at')} created_at,${T('updated_at')} updated_at`
// The caller's own entries always show. A department sees its team's. Related entries also show to whoever
// holds a task (themselves, or their department's) on the same customer, request or job.
// $1 all, $2 department, $3 assigned, $4 caller's principal.
const ME = `(select id from staff where actor=$4)`
const DEPT = `(select department from staff where actor=$4)`
const TASKED = `exists(select 1 from task t
 left join request r on r.id=t.request left join job j on j.id=t.job
 left join work_order w on w.id=t.work left join job jw on jw.id=w.job
 where (i.request IN (r.id,j.request,jw.request) OR i.job IN (j.id,jw.id) OR i.customer IN (r.owner,j.owner,jw.owner))
 AND (($2::boolean AND t.department=${DEPT}) OR ($3::boolean AND t.owner=${ME})))`
const REACH = `($1::boolean OR i.agent=${ME}
 OR ($2::boolean AND exists(select 1 from staff s where s.id=i.agent AND s.department=${DEPT}))
 OR (i.visibility='related' AND ${TASKED}))`
const args = (r: InteractionReach, self: string) => [r.all, r.department, r.assigned, self]
const shape = (r: Record<string, unknown>) => {
  for (const k of ['customer', 'request', 'job', 'follow_up', 'completed'])
    if (r[k] === null) delete r[k]
  return r as never
}

export class InteractionRepository implements InteractionPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<InteractionPort['list']>[0],
    f: Parameters<InteractionPort['list']>[1],
    self: string,
    x: InteractionReach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from interaction i where ${REACH}
 AND ($5::uuid IS NULL OR i.customer=$5) AND ($6::uuid IS NULL OR i.request=$6)
 AND ($7::uuid IS NULL OR i.job=$7) AND ($8::uuid IS NULL OR i.agent=$8)
 AND ($9::timestamptz IS NULL OR i.updated_at>$9)
 AND ($10::timestamptz IS NULL OR (i.updated_at,i.id)>($10,$11::uuid))
 ORDER BY i.updated_at,i.id LIMIT $12`,
      [
        ...args(x, self),
        f.customer ?? null,
        f.request ?? null,
        f.job ?? null,
        f.agent ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, x: InteractionReach) {
    const row = (
      await this.db.query(`select ${COLS} from interaction i where i.id=$5 AND ${REACH}`, [
        ...args(x, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  create(i: Parameters<InteractionPort['create']>[0]) {
    const scope = 'post_interactions',
      v = i.value
    return stopping<InteractionOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      const me = (await m.query(`select id from staff where actor=$1 AND active`, [i.actor]))[0]
      if (!me) throw stop('no_staff')
      if (new Date(v.occurred).getTime() > Date.now() + INTERACTION_SKEW_MINUTES * 60_000)
        throw stop('future')
      const cust = v.customer
        ? (await m.query(`select id from customer where id=$1`, [v.customer]))[0]
        : null
      const req = v.request
        ? (await m.query(`select id,owner from request where id=$1`, [v.request]))[0]
        : null
      const job = v.job
        ? (await m.query(`select id,request,owner from job where id=$1`, [v.job]))[0]
        : null
      if ((v.customer && !cust) || (v.request && !req) || (v.job && !job))
        throw stop('invalid_reference')
      // The links must describe one situation, and an entry cannot be filed against someone else's customer.
      if (job && req && job.request !== req.id) throw stop('mismatch')
      for (const e of [req, job])
        if (e && v.customer && e.owner && e.owner !== v.customer) throw stop('mismatch')
      if (!i.reach.all) {
        const [r, d, a] = [i.reach.all, i.reach.department, i.reach.assigned]
        const ok = (
          await m.query(
            `select ($1::boolean OR exists(select 1 from task t
 left join request r on r.id=t.request left join job j on j.id=t.job
 left join work_order w on w.id=t.work left join job jw on jw.id=w.job
 where ($5::uuid IS NULL OR $5 IN (r.owner,j.owner,jw.owner))
 AND ($6::uuid IS NULL OR $6 IN (r.id,j.request,jw.request))
 AND ($7::uuid IS NULL OR $7 IN (j.id,jw.id))
 AND (($2::boolean AND t.department=${DEPT}) OR ($3::boolean AND t.owner=${ME})))) ok`,
            [r, d, a, i.actor, v.customer ?? null, v.request ?? null, v.job ?? null],
          )
        )[0].ok
        if (!ok) throw stop('out_of_reach')
      }
      await m.query(
        `insert into interaction(id,customer,request,job,agent,channel,direction,occurred,summary,outcome,follow_up,visibility)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          i.id,
          v.customer ?? null,
          v.request ?? null,
          v.job ?? null,
          me.id,
          v.channel,
          v.direction,
          v.occurred,
          v.summary,
          v.outcome,
          v.follow_up ?? null,
          v.visibility,
        ],
      )
      // The log never copies the summary: it may hold personal detail.
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'interaction_create','interaction',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.actor,
          i.id,
          JSON.stringify({ channel: v.channel, direction: v.direction, follow_up: !!v.follow_up }),
          i.correlation,
        ],
      )
      const receipt: Receipt = { id: i.id, version: 1, state: 'logged', correlation: i.correlation }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  complete(i: Parameters<InteractionPort['complete']>[0]) {
    const scope = 'post_interactions_id_complete'
    return stopping<InteractionOutcome>(this.db, async (m) => {
      const row = (
        await m.query(
          `select i.version,i.follow_up,i.completed from interaction i
 where i.id=$5 AND ${REACH} for update of i`,
          [...args(i.reach, i.actor), i.id],
        )
      )[0]
      if (!row) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (row.version !== i.version) throw stop('stale')
      if (!row.follow_up) throw stop('no_follow_up')
      if (row.completed) throw stop('completed')
      const [upd] = (await m.query(
        `update interaction set completed=now(),outcome=$2,updated_at=now(),version=version+1 where id=$1 returning version`,
        [i.id, i.outcome],
      )) as [{ version: number }[], number]
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,correlation,occurred)
 values($1,$2,'interaction_complete','interaction',$3,$4,now())`,
        [randomUUID(), i.actor, i.id, i.correlation],
      )
      const receipt: Receipt = {
        id: i.id,
        version: upd[0].version,
        state: 'completed',
        correlation: i.correlation,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
