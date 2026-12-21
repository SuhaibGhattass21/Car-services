import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type { TrainingOutcome, Trainings } from '../../application/ports/training-record.port'
import type { Receipt } from '../../../../shared/receipt'
import type { Training } from '../../domain/rules/training.rules'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'

const stop = (outcome: Exclude<TrainingOutcome['outcome'], 'done' | 'replay'>) =>
  new Stop<TrainingOutcome>({ outcome } as TrainingOutcome)
const T = (c: string) => `to_char(t.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
// A verified record past its expiry reads as expired even before anything stores that state.
const STATE = `(case when t.state='verified' AND t.expires IS NOT NULL AND t.expires<=now() then 'expired' else t.state end)`
const COLS = `t.id,t.version,t.staff,t.category,t.skill,t.trainer,${T('completed')} completed,${T('expires')} expires,
 t.proof,t.verifier,${STATE} state,${T('created_at')} created_at,${T('updated_at')} updated_at`
const shape = (r: Record<string, unknown>) => {
  for (const k of ['trainer', 'completed', 'expires', 'proof', 'verifier'])
    if (r[k] === null) delete r[k]
  return r as unknown as Training & { mark: string }
}
// $1 all, $2 department, $3 direct reports, $4 own, $5 caller's principal.
const REACH = `($1::boolean
 OR ($2::boolean AND w.department=(select department from staff where actor=$5))
 OR ($3::boolean AND w.manager=(select id from staff where actor=$5))
 OR ($4::boolean AND w.actor=$5))`
const FROM = `training t join staff w ON w.id=t.staff`
type Reach = Parameters<Trainings['list']>[3]
const args = (r: Reach, self: string) => [r.all, r.department, r.reports, r.own, self]

export class PostgresTrainings implements Trainings {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<Trainings['list']>[0],
    f: Parameters<Trainings['list']>[1],
    self: string,
    r: Reach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from ${FROM} where ${REACH}
 AND ($6::uuid IS NULL OR t.staff=$6) AND ($7::uuid IS NULL OR t.proof=$7) AND ($8::uuid IS NULL OR t.verifier=$8)
 AND ($9::text IS NULL OR ${STATE}=$9)
 AND ($10::timestamptz IS NULL OR t.updated_at>$10)
 AND ($11::timestamptz IS NULL OR (t.updated_at,t.id)>($11,$12::uuid))
 ORDER BY t.updated_at,t.id LIMIT $13`,
      [
        ...args(r, self),
        f.staff ?? null,
        f.proof ?? null,
        f.verifier ?? null,
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, r: Reach) {
    const row = (
      await this.db.query(`select ${COLS} from ${FROM} where t.id=$6 AND ${REACH}`, [
        ...args(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  private async lock(m: EntityManager, id: string) {
    return (
      await m.query(
        `select t.id,t.version,t.state,t.staff,t.proof,t.completed,t.expires,t.expires<=now() past,w.actor
 from training t join staff w ON w.id=t.staff where t.id=$1 for update of t`,
        [id],
      )
    )[0]
  }
  /** A proof file must be scanned clean. A person may only attach their own. */
  private async proofOk(m: EntityManager, proof: string, owner: string | null) {
    const a = (await m.query(`select owner,state from asset where id=$1`, [proof]))[0]
    return !!a && a.state === 'clean' && (owner === null || a.owner === owner)
  }
  private async audit(
    m: EntityManager,
    actor: string,
    action: string,
    id: string,
    before: unknown,
    after: unknown,
    correlation: string,
  ) {
    await m.query(
      `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,correlation,occurred)
 values($1,$2,$3,'training',$4,$5,$6,$7,now())`,
      [randomUUID(), actor, action, id, JSON.stringify(before), JSON.stringify(after), correlation],
    )
  }
  create(i: Parameters<Trainings['create']>[0]) {
    return stopping<TrainingOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, 'post_trainings', i.key, i.requestHash, i.receipt)
      const v = i.value
      const w = (
        await m.query(`select w.id from staff w where w.id=$6 AND w.active AND ${REACH}`, [
          ...args({ ...i.reach, own: false }, i.actor),
          v.staff,
        ])
      )[0]
      if (!w) throw stop('unknown_staff')
      if (v.proof && !(await this.proofOk(m, v.proof, null))) throw stop('bad_proof')
      await m.query(
        `insert into training(id,staff,category,skill,trainer,completed,expires,proof,state) values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          i.id,
          v.staff,
          v.category,
          v.skill,
          v.trainer ?? null,
          v.completed ?? null,
          v.expires ?? null,
          v.proof ?? null,
          v.completed ? 'completed' : 'assigned',
        ],
      )
      await this.audit(
        m,
        i.actor,
        'training_create',
        i.id,
        {},
        { staff: v.staff, category: v.category, skill: v.skill, state: i.receipt.state },
        i.correlation,
      )
      return { outcome: 'done', receipt: i.receipt }
    })
  }
  complete(i: Parameters<Trainings['complete']>[0]) {
    return stopping<TrainingOutcome>(this.db, async (m) => {
      const t = await this.lock(m, i.id)
      // Only the person it is assigned to. Anyone else sees nothing.
      if (!t || t.actor !== i.actor) throw stop('not_found')
      await claimKey<Receipt>(m, 'post_trainings_id_complete', i.key, i.requestHash, null)
      if (t.version !== i.version) throw stop('stale')
      if (t.state !== 'assigned') throw stop('invalid_state')
      if (t.expires && Date.parse(i.completed) >= new Date(t.expires).getTime())
        throw stop('expiry_conflict')
      if (i.proof && !(await this.proofOk(m, i.proof, i.actor))) throw stop('bad_proof')
      const [upd] = (await m.query(
        `update training set state='completed',completed=$2,proof=coalesce($3,proof),updated_at=now(),version=version+1
 where id=$1 returning version,state`,
        [i.id, i.completed, i.proof ?? null],
      )) as [{ version: number; state: string }[], number]
      await this.audit(
        m,
        i.actor,
        'training_complete',
        i.id,
        { state: 'assigned' },
        { state: 'completed', completed: i.completed, proof: i.proof ?? null },
        i.correlation,
      )
      const receipt: Receipt = {
        id: i.id,
        version: upd[0].version,
        state: upd[0].state,
        correlation: i.correlation,
      }
      await saveReceipt(m, 'post_trainings_id_complete', i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  verify(i: Parameters<Trainings['verify']>[0]) {
    return stopping<TrainingOutcome>(this.db, async (m) => {
      const t = await this.lock(m, i.id)
      const inReach =
        t &&
        (
          await m.query(`select 1 from staff w where w.id=$6 AND ${REACH}`, [
            ...args({ ...i.reach, own: false }, i.actor),
            t.staff,
          ])
        )[0]
      if (!t || !inReach) throw stop('not_found')
      const me = (await m.query(`select id from staff where actor=$1 AND active`, [i.actor]))[0]
      // Verification has to be independent of the person it is about.
      if (!me || me.id === t.staff) throw stop('self_verify')
      await claimKey<Receipt>(m, 'post_trainings_id_verify', i.key, i.requestHash, null)
      if (t.version !== i.version) throw stop('stale')
      if (t.state !== 'completed') throw stop('invalid_state')
      if (!t.proof) throw stop('no_proof')
      if (t.expires && t.past) throw stop('expired')
      const [upd] = (await m.query(
        `update training set state='verified',verifier=$2,updated_at=now(),version=version+1 where id=$1 returning version,state`,
        [i.id, me.id],
      )) as [{ version: number; state: string }[], number]
      await this.audit(
        m,
        i.actor,
        'training_verify',
        i.id,
        { state: 'completed' },
        { state: 'verified', verifier: me.id },
        i.correlation,
      )
      const receipt: Receipt = {
        id: i.id,
        version: upd[0].version,
        state: upd[0].state,
        correlation: i.correlation,
      }
      await saveReceipt(m, 'post_trainings_id_verify', i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
