import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { SyncOutcome, SyncPort } from '../../application/ports/sync.port'
import {
  SYNC_PURPOSE,
  SYNC_SKEW_MINUTES,
  type SyncEvent,
  type SyncResult,
} from '../../domain/rules/sync.rules'

type Refusal = Exclude<SyncOutcome['outcome'], 'done' | 'replay'>
const stop = (outcome: Refusal) => new Stop<SyncOutcome>({ outcome } as SyncOutcome)

/** One captured item. Returns its outcome and the task's current version. */
async function item(
  m: EntityManager,
  staff: string,
  principal: string,
  device: string,
  e: SyncEvent,
  correlation: string,
): Promise<SyncResult> {
  const prior = (
    await m.query(
      `select outcome from sync_item where staff=$1 AND device=$2 AND client_id=$3 for update`,
      [staff, device, e.client_id],
    )
  )[0]
  // The task must be one this person holds right now. Anything else looks the same as a missing task.
  const task = (
    await m.query(
      `select id,version,work,job,request,state from task where id=$1 AND owner=$2 for share`,
      [e.target, staff],
    )
  )[0]
  const record = async (outcome: SyncResult['outcome']) => {
    if (prior)
      await m.query(
        `update sync_item set outcome=$4,target=$5,version_seen=$6,captured=$7,updated_at=now(),version=version+1
 where staff=$1 AND device=$2 AND client_id=$3`,
        [staff, device, e.client_id, outcome, e.target, e.version_seen, e.captured],
      )
    else
      await m.query(
        `insert into sync_item(id,staff,device,client_id,target,version_seen,captured,outcome) values($1,$2,$3,$4,$5,$6,$7,$8)`,
        [randomUUID(), staff, device, e.client_id, e.target, e.version_seen, e.captured, outcome],
      )
  }
  // Applied is final. A resend gets the same answer and writes nothing.
  if (prior?.outcome === 'applied')
    return { client_id: e.client_id, outcome: 'applied', current_version: task?.version ?? 0 }
  const refuse = async (outcome: 'conflict' | 'rejected', version: number) => {
    await record(outcome)
    return { client_id: e.client_id, outcome, current_version: version }
  }
  if (!task || !['claimed', 'returned'].includes(task.state))
    return refuse('rejected', task?.version ?? 0)
  const anchor = task.work
    ? ['work_order', task.work]
    : task.job
      ? ['job', task.job]
      : task.request
        ? ['request', task.request]
        : null
  if (!anchor) return refuse('rejected', task.version)
  if (new Date(e.captured).getTime() > Date.now() + SYNC_SKEW_MINUTES * 60_000)
    return refuse('rejected', task.version)
  if (e.version_seen !== task.version) return refuse('conflict', task.version)
  // Every file is one this person uploaded and finished. A bad one rejects the whole item.
  const files = await m.query(
    `select id from asset where id=any($1) AND owner=$2 AND state IN ('quarantined','clean')`,
    [e.assets, principal],
  )
  if (files.length !== e.assets.length) return refuse('rejected', task.version)
  for (const a of e.assets)
    await m.query(
      `insert into attachment(id,asset,target_type,target,purpose,visibility)
 select $1,$2,$3,$4,$5,'related'
 where not exists(select 1 from attachment where asset=$2 AND target_type=$3 AND target=$4 AND purpose=$5)`,
      [randomUUID(), a, anchor[0], anchor[1], SYNC_PURPOSE],
    )
  await record('applied')
  await m.query(
    `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'sync_apply','task',$3,$4,$5,now())`,
    [
      randomUUID(),
      principal,
      e.target,
      JSON.stringify({ client_id: e.client_id, assets: e.assets.length }),
      correlation,
    ],
  )
  return { client_id: e.client_id, outcome: 'applied', current_version: task.version }
}

export class SyncRepository implements SyncPort {
  constructor(private readonly db: DataSource) {}
  async run(i: Parameters<SyncPort['run']>[0]) {
    const scope = 'post_sync_field'
    const out = await stopping<SyncOutcome | { outcome: 'replay'; receipt: { results: SyncResult[] } }>(
      this.db,
      async (m) => {
        const staff = (await m.query(`select id from staff where actor=$1 AND active`, [i.principal]))[0]
        if (!staff) throw stop('not_found')
        const device = (await m.query(`select device from session_record where id=$1`, [i.session]))[0]
          ?.device
        if (!device) throw stop('not_found')
        await claimKey<{ results: SyncResult[] }>(m, scope, i.key, i.requestHash, null)
        // One person's sync runs one at a time, so the same item cannot be applied twice.
        await m.query(`select pg_advisory_xact_lock(hashtext($1))`, ['sync:' + staff.id])
        const results: SyncResult[] = []
        for (const e of i.events)
          results.push(await item(m, staff.id, i.principal, device, e, i.correlation))
        await saveReceipt(m, scope, i.key, { results })
        return { outcome: 'done', results } as SyncOutcome
      },
    )
    if ('receipt' in out) return { outcome: 'replay', results: out.receipt.results } as SyncOutcome
    return out as SyncOutcome
  }
}
