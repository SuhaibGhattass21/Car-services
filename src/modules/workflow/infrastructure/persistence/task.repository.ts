import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { TaskOutcome, TaskReach, TaskWrite, TaskPort } from '../../application/ports/task.port'
import { MAX_OPEN_TASKS, TASK_FILTERS } from '../../domain/rules/task.rules'

type Refusal = Exclude<TaskOutcome['outcome'], 'done' | 'replay'>
const stop = (outcome: Refusal) => new Stop<TaskOutcome>({ outcome } as TaskOutcome)
const T = (c: string) => `to_char(t.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `t.id,t.version,t.department,t.role,t.request,t.job,t.work,t.kind,t.target_type,t.target,t.owner,${T('claimed')} claimed,${T('due')} due,${T('finished')} finished,t.state,${T('created_at')} created_at,${T('updated_at')} updated_at`
// $1 all, $2 department, $3 own, $4 related, $5 caller's principal.
const REACH = `($1::boolean
 OR ($2::boolean AND t.department=(select department from staff where actor=$5))
 OR ($3::boolean AND t.owner=(select id from staff where actor=$5))
 OR ($4::boolean AND t.owner IN (select id from staff where manager=(select id from staff where actor=$5))))`
const args = (r: TaskReach, self: string) => [r.all, r.department, r.own, r.related, self]
const shape = (r: Record<string, unknown>) => {
  for (const k of ['request', 'job', 'work', 'owner', 'claimed', 'due', 'finished'])
    if (r[k] === null) delete r[k]
  return r as never
}
type Row = {
  id: string
  version: number
  department: string
  role: string
  request: string | null
  job: string | null
  owner: string | null
  state: string
}
const OPEN = ['queued', 'claimed', 'submitted', 'returned']

export class TaskRepository implements TaskPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<TaskPort['list']>[0],
    f: Parameters<TaskPort['list']>[1],
    self: string,
    r: TaskReach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from task t where ${REACH}
 AND ($6::uuid IS NULL OR t.department=$6) AND ($7::uuid IS NULL OR t.role=$7) AND ($8::uuid IS NULL OR t.request=$8)
 AND ($9::uuid IS NULL OR t.job=$9) AND ($10::uuid IS NULL OR t.work=$10) AND ($11::uuid IS NULL OR t.owner=$11)
 AND ($12::text IS NULL OR t.state=$12)
 AND ($13::timestamptz IS NULL OR t.updated_at>$13)
 AND ($14::timestamptz IS NULL OR (t.updated_at,t.id)>($14,$15::uuid))
 ORDER BY t.updated_at,t.id LIMIT $16`,
      [
        ...args(r, self),
        ...TASK_FILTERS.map((k) => f[k] ?? null),
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, r: TaskReach) {
    const row = (
      await this.db.query(`select ${COLS} from task t where t.id=$6 AND ${REACH}`, [
        ...args(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }

  /** Does the caller act with authority over this task as a manager? */
  private async authority(m: EntityManager, actor: string, r: TaskReach, t: Row) {
    if (r.all) return true
    return !!(
      await m.query(
        `select 1 from staff me where me.actor=$1
 AND (($2::boolean AND me.department=$4) OR ($3::boolean AND $5::uuid IN (select id from staff where manager=me.id)))`,
        [actor, r.department, r.related, t.department, t.owner],
      )
    )[0]
  }
  /** Can this person take this task now? Throws the refusal otherwise. */
  private async eligible(m: EntityManager, staffId: string, t: Row) {
    // The person's own row is locked so two claims by one person cannot both slip under the workload limit.
    const s = (
      await m.query(
        `select s.id,s.department from staff s join principal p on p.id=s.actor
 where s.id=$1 AND s.active AND p.state='active' for update of s`,
        [staffId],
      )
    )[0]
    if (!s || s.department !== t.department) throw stop('not_eligible')
    const role = (
      await m.query(
        `select 1 from staff_role r join role ro on ro.id=r.role
 where r.staff=$1 AND r.role=$2 AND ro.active AND r.starts<=now() AND (r.ends IS NULL OR r.ends>now())`,
        [staffId, t.role],
      )
    )[0]
    if (!role) throw stop('not_eligible')
    if (
      (
        await m.query(
          `select 1 from leave_request where staff=$1 AND state='approved' AND starts<=now() AND ends>now() limit 1`,
          [staffId],
        )
      )[0]
    )
      throw stop('on_leave')
    const open = (
      await m.query(`select count(*)::int c from task where owner=$1 AND state='claimed' AND id<>$2`, [
        staffId,
        t.id,
      ])
    )[0].c
    if (open >= MAX_OPEN_TASKS) throw stop('overloaded')
    // Prerequisites must be approved. A parallel link does not make the other task a prerequisite.
    if (
      (
        await m.query(
          `select 1 from task_link l join task p on p.id=l.predecessor
 where l.successor=$1 AND l.mode='required' AND p.state<>'approved' limit 1`,
          [t.id],
        )
      )[0]
    )
      throw stop('blocked')
  }
  private async audit(
    m: EntityManager,
    actor: string,
    action: string,
    id: string,
    before: unknown,
    after: unknown,
    reason: string | null,
    correlation: string,
  ) {
    await m.query(
      `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,reason,correlation,occurred)
 values($1,$2,$3,'task',$4,$5,$6,$7,$8,now())`,
      [
        randomUUID(),
        actor,
        action,
        id,
        JSON.stringify(before),
        JSON.stringify(after),
        reason,
        correlation,
      ],
    )
  }

  write(i: TaskWrite) {
    const scope = `post_tasks_id_${i.action}`
    return stopping<TaskOutcome>(this.db, async (m) => {
      // Two tasks that are linked are locked together, always in id order, so crossed requests cannot deadlock.
      if (i.action === 'parallel')
        await m.query(`select id from task where id=any($1::uuid[]) order by id for update`, [
          [i.id, i.value.successor],
        ])
      const t = (
        await m.query(
          `select id,version,department,role,request,job,owner,state from task where id=$1 for update`,
          [i.id],
        )
      )[0] as Row | undefined
      if (!t) throw stop('not_found')
      const [me] = await m.query(`select id from staff where actor=$1`, [i.actor])
      if (!me) throw stop('not_found')
      // Who may even know the task exists. Anyone else sees nothing.
      if (i.action === 'claim') {
        if (
          t.department !==
          (await m.query(`select department from staff where id=$1`, [me.id]))[0].department
        )
          throw stop('not_found')
      } else if (i.action === 'submit') {
        if (t.owner !== me.id) throw stop('not_found')
      } else if (!(await this.authority(m, i.actor, i.reach, t))) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      // A claim races on purpose: the loser learns the task is taken, not that its version moved.
      if (i.action !== 'claim' && t.version !== i.version) throw stop('stale')
      const before = { state: t.state, owner: t.owner }
      let after: Record<string, unknown> = {}
      let reason: string | null = null
      let upd: { version: number; state: string } | undefined
      const update = async (sql: string, params: unknown[]) => {
        const [rows] = (await m.query(sql, params)) as [{ version: number; state: string }[], number]
        upd = rows[0]
      }
      switch (i.action) {
        case 'claim': {
          if (t.state === 'claimed' || t.state === 'submitted') throw stop('taken')
          if (t.state !== 'queued' && t.state !== 'returned') throw stop('invalid_state')
          await this.eligible(m, me.id, t)
          await update(
            `update task set state='claimed',owner=$2,claimed=now(),updated_at=now(),version=version+1 where id=$1 returning version,state`,
            [t.id, me.id],
          )
          after = { state: 'claimed', owner: me.id }
          break
        }
        case 'submit': {
          if (t.state !== 'claimed') throw stop('invalid_state')
          const result = i.value.result as string
          // The evidence must be a form the claimant filled in.
          const ok = (
            await m.query(`select 1 from submission where id=$1 AND author=$2`, [result, i.actor])
          )[0]
          if (!ok) throw stop('invalid_result')
          await update(
            `update task set state='submitted',updated_at=now(),version=version+1 where id=$1 returning version,state`,
            [t.id],
          )
          after = { state: 'submitted', result }
          break
        }
        case 'route': {
          if (t.state !== 'submitted') throw stop('invalid_state')
          const v = i.value as { decision: 'approve' | 'return'; reason?: string }
          reason = v.reason ?? null
          if (v.decision === 'approve') {
            // Nobody approves their own work.
            const own = t.owner
              ? (await m.query(`select 1 from staff where id=$1 AND actor=$2`, [t.owner, i.actor]))[0]
              : null
            if (own) throw stop('self_approval')
            await update(
              `update task set state='approved',finished=now(),updated_at=now(),version=version+1 where id=$1 returning version,state`,
              [t.id],
            )
            // Tasks that were waiting on this one are released by the claim check. Count them for the record.
            const freed = (
              await m.query(
                `select l.successor from task_link l join task s on s.id=l.successor
 where l.predecessor=$1 AND l.mode='required' AND s.state='queued'
 AND NOT EXISTS (select 1 from task_link o join task p on p.id=o.predecessor
   where o.successor=l.successor AND o.mode='required' AND p.state<>'approved')`,
                [t.id],
              )
            ).map((r: { successor: string }) => r.successor)
            after = { state: 'approved', released: freed }
          } else {
            // Back to the department queue for correction. The submitted evidence stays where it is.
            await update(
              `update task set state='returned',owner=NULL,claimed=NULL,updated_at=now(),version=version+1 where id=$1 returning version,state`,
              [t.id],
            )
            after = { state: 'returned' }
          }
          break
        }
        case 'cancel': {
          if (!OPEN.includes(t.state)) throw stop('invalid_state')
          reason = i.value.reason as string
          await update(
            `update task set state='cancelled',finished=now(),updated_at=now(),version=version+1 where id=$1 returning version,state`,
            [t.id],
          )
          // Work that could never start without this task goes too. Approved work and its evidence stay.
          const [stopped] = (await m.query(
            `with recursive dep(id) as (
   select l.successor from task_link l where l.predecessor=$1 AND l.mode='required'
   union
   select l.successor from task_link l join dep d on d.id=l.predecessor where l.mode='required')
 update task set state='cancelled',finished=now(),updated_at=now(),version=version+1
 where id in (select id from dep) AND state in ('queued','claimed','submitted','returned') returning id`,
            [t.id],
          )) as [{ id: string }[], number]
          after = { state: 'cancelled', also_cancelled: stopped.map((r) => r.id) }
          break
        }
        case 'reassign': {
          if (t.state !== 'queued' && t.state !== 'claimed' && t.state !== 'returned')
            throw stop('invalid_state')
          const target = i.value.staff as string
          reason = i.value.reason as string
          if (t.owner === target) throw stop('same_owner')
          await this.eligible(m, target, t)
          await update(
            `update task set state='claimed',owner=$2,claimed=now(),updated_at=now(),version=version+1 where id=$1 returning version,state`,
            [t.id, target],
          )
          after = { state: 'claimed', owner: target }
          break
        }
        case 'parallel': {
          const other = i.value.successor as string
          if (other === t.id) throw stop('unknown_successor')
          // Lock the second task too, always in id order.
          const s = (
            await m.query(`select id,request,job,state from task where id=$1 for update`, [other])
          )[0] as { id: string; request: string | null; job: string | null; state: string } | undefined
          if (!s || !OPEN.includes(s.state) || !OPEN.includes(t.state)) throw stop('unknown_successor')
          const related = (t.request && t.request === s.request) || (t.job && t.job === s.job)
          if (!related) throw stop('unrelated')
          if (
            (
              await m.query(
                `select 1 from task_link where (predecessor=$1 AND successor=$2) OR (predecessor=$2 AND successor=$1)`,
                [t.id, s.id],
              )
            )[0]
          )
            throw stop('already_linked')
          // Running side by side may not skip a dependency: neither may need the other, even through others.
          const chain = (
            await m.query(
              `with recursive dep(id) as (
   select l.successor from task_link l where l.predecessor=$1 AND l.mode='required'
   union select l.successor from task_link l join dep d on d.id=l.predecessor where l.mode='required')
 select 1 from dep where id=$2`,
              [t.id, s.id],
            )
          )[0]
          const back = (
            await m.query(
              `with recursive dep(id) as (
   select l.successor from task_link l where l.predecessor=$1 AND l.mode='required'
   union select l.successor from task_link l join dep d on d.id=l.predecessor where l.mode='required')
 select 1 from dep where id=$2`,
              [s.id, t.id],
            )
          )[0]
          if (chain || back) throw stop('dependent')
          await m.query(
            `insert into task_link(id,predecessor,successor,mode,authorized_by) values($1,$2,$3,'parallel',$4)`,
            [randomUUID(), t.id, s.id, me.id],
          )
          after = { parallel_with: s.id }
          upd = { version: t.version, state: t.state }
          break
        }
      }
      await this.audit(m, i.actor, 'task_' + i.action, i.id, before, after, reason, i.correlation)
      const receipt: Receipt = {
        id: i.id,
        version: upd!.version,
        state: upd!.state,
        correlation: i.correlation,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
