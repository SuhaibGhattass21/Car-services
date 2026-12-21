import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { DiagnosisWritePort } from '../../application/ports/diagnosis-write.port'
import { OPEN_DIAGNOSIS_STATES } from '../../domain/enums/diagnosis-state.enum'
import { DECISION_STATE, ETA_SKEW_MS } from '../../domain/rules/diagnosis.rules'
import { DIAGNOSIS_REACH, JOB_RULE, reachArgs } from './diagnosis-reach.repository'

type Create = Awaited<ReturnType<DiagnosisWritePort['create']>>
type Submit = Awaited<ReturnType<DiagnosisWritePort['submit']>>
type Decide = Awaited<ReturnType<DiagnosisWritePort['decide']>>
type Revise = Awaited<ReturnType<DiagnosisWritePort['revise']>>
const stop = <T>(outcome: string) => new Stop<T>({ outcome } as T)
const AUDIT = `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,reason,correlation,occurred)
 values($1,$2,$3,'diagnosis',$4,$5,$6,$7,$8,now())`
type Locked = {
  id: string
  version: number
  state: string
  author: string
  work: string
  form: string
  findings: string
  proposed: string
  labor: string
}

export class DiagnosisWriteRepository implements DiagnosisWritePort {
  constructor(private readonly db: DataSource) {}
  private async staffOf(m: EntityManager, principal: string) {
    return (await m.query(`select id from staff where actor=$1`, [principal]))[0]?.id as
      string | undefined
  }
  private async lock(
    m: EntityManager,
    i: { id: string; principal: string; reach: Parameters<typeof reachArgs>[0] },
  ) {
    const d = (
      await m.query(
        `select d.id,d.version,d.state,d.author,d.work,d.form,d.findings,d.proposed,d.labor from diagnosis d
 where d.id=$5 AND ${DIAGNOSIS_REACH} for update of d`,
        [...reachArgs(i.reach, i.principal), i.id],
      )
    )[0] as Locked | undefined
    return d
  }
  /** A diagnosis form filled in for this work order, and not already used by another diagnosis. */
  private async checkForm<T>(m: EntityManager, form: string, work: string, self: string | null) {
    const f = (
      await m.query(
        `select s.work,t.kind from submission s join template t on t.id=s.template where s.id=$1`,
        [form],
      )
    )[0]
    if (!f || f.work !== work || f.kind !== 'diagnosis') throw stop<T>('invalid_form')
    const used = await m.query(
      `select 1 from diagnosis where form=$1 AND ($2::uuid IS NULL OR id<>$2)`,
      [form, self],
    )
    if (used.length > 0) throw stop<T>('form_in_use')
  }
  create(i: Parameters<DiagnosisWritePort['create']>[0]) {
    const scope = 'post_diagnoses',
      v = i.value
    return stopping<Create>(this.db, async (m) => {
      const author = await this.staffOf(m, i.principal)
      if (!author) throw stop<Create>('not_staff')
      // Locking the work order keeps two people from opening a diagnosis on it at once.
      const w = (
        await m.query(
          `select w.id,w.state from work_order w where w.id=$5
 AND exists(select 1 from job j where j.id=w.job AND ${JOB_RULE}) for update of w`,
          [...reachArgs(i.reach, i.principal), v.work],
        )
      )[0]
      if (!w) throw stop<Create>('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (['completed', 'cancelled'].includes(w.state)) throw stop<Create>('work_closed')
      await this.checkForm<Create>(m, v.form, w.id, null)
      if (
        v.workshop &&
        (
          await m.query(`select 1 from provider where id=$1 AND kind='workshop' AND active`, [
            v.workshop,
          ])
        ).length === 0
      )
        throw stop<Create>('invalid_workshop')
      if (
        (
          await m.query(`select 1 from diagnosis where work=$1 AND state=any($2) limit 1`, [
            w.id,
            OPEN_DIAGNOSIS_STATES,
          ])
        ).length > 0
      )
        throw stop<Create>('diagnosis_open')
      if (Date.parse(v.eta) < Date.now() - ETA_SKEW_MS) throw stop<Create>('invalid_eta')
      const id = randomUUID()
      await m.query(
        `insert into diagnosis(id,work,workshop,author,form,symptoms,findings,components,proposed,labor,severity,eta,notes,state)
 values($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,$13,'draft')`,
        [
          id,
          w.id,
          v.workshop ?? null,
          author,
          v.form,
          v.symptoms,
          v.findings,
          JSON.stringify(v.components),
          v.proposed,
          v.labor,
          v.severity,
          v.eta,
          v.notes ?? null,
        ],
      )
      await m.query(AUDIT, [
        randomUUID(),
        i.principal,
        'diagnosis_create',
        id,
        null,
        JSON.stringify({ work: w.id, form: v.form }),
        null,
        i.correlation,
      ])
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'draft',
        correlation: i.correlation,
        related: [w.id],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  submit(i: Parameters<DiagnosisWritePort['submit']>[0]) {
    const scope = 'post_diagnoses_id_submit'
    return stopping<Submit>(this.db, async (m) => {
      const d = await this.lock(m, i)
      if (!d) throw stop<Submit>('not_found')
      const me = await this.staffOf(m, i.principal)
      if (d.author !== me && !i.reach.all) throw stop<Submit>('not_author')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (d.version !== i.version) throw stop<Submit>('stale')
      if (d.state !== 'draft') throw stop<Submit>('not_draft')
      await m.query(
        `update diagnosis set state='submitted',version=version+1,updated_at=now() where id=$1`,
        [d.id],
      )
      await m.query(AUDIT, [
        randomUUID(),
        i.principal,
        'diagnosis_submit',
        d.id,
        null,
        JSON.stringify({ from: d.state, to: 'submitted' }),
        null,
        i.correlation,
      ])
      const receipt: Receipt = {
        id: d.id,
        version: d.version + 1,
        state: 'submitted',
        correlation: i.correlation,
        related: [d.work],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  decide(i: Parameters<DiagnosisWritePort['decide']>[0]) {
    const scope = 'post_diagnoses_id_decide',
      v = i.value
    return stopping<Decide>(this.db, async (m) => {
      const d = await this.lock(m, i)
      if (!d) throw stop<Decide>('not_found')
      if (d.author === (await this.staffOf(m, i.principal))) throw stop<Decide>('author_cannot_decide')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (d.version !== i.version) throw stop<Decide>('stale')
      if (d.state !== 'submitted') throw stop<Decide>('not_submitted')
      const to = DECISION_STATE[v.decision]
      await m.query(`update diagnosis set state=$2,version=version+1,updated_at=now() where id=$1`, [
        d.id,
        to,
      ])
      await m.query(AUDIT, [
        randomUUID(),
        i.principal,
        'diagnosis_decide',
        d.id,
        null,
        JSON.stringify({ decision: v.decision, from: d.state, to }),
        v.reason ?? null,
        i.correlation,
      ])
      const receipt: Receipt = {
        id: d.id,
        version: d.version + 1,
        state: to,
        correlation: i.correlation,
        related: [d.work],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  revise(i: Parameters<DiagnosisWritePort['revise']>[0]) {
    const scope = 'post_diagnoses_id_revise',
      v = i.value
    return stopping<Revise>(this.db, async (m) => {
      const d = await this.lock(m, i)
      if (!d) throw stop<Revise>('not_found')
      const me = await this.staffOf(m, i.principal)
      if (d.author !== me && !i.reach.all) throw stop<Revise>('not_author')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (d.version !== i.version) throw stop<Revise>('stale')
      if (d.state !== 'returned') throw stop<Revise>('not_returned')
      await this.checkForm<Revise>(m, v.form, d.work, d.id)
      await m.query(
        `update diagnosis set form=$2,findings=$3,proposed=$4,labor=$5,state='draft',version=version+1,updated_at=now() where id=$1`,
        [d.id, v.form, v.findings, v.proposed, v.labor],
      )
      // The returned version is kept in the audit trail, with the reason it was changed.
      await m.query(AUDIT, [
        randomUUID(),
        i.principal,
        'diagnosis_revise',
        d.id,
        JSON.stringify({
          version: d.version,
          state: d.state,
          form: d.form,
          findings: d.findings,
          proposed: d.proposed,
          labor: Number(d.labor),
        }),
        JSON.stringify({ form: v.form, findings: v.findings, proposed: v.proposed, labor: v.labor }),
        v.reason,
        i.correlation,
      ])
      const receipt: Receipt = {
        id: d.id,
        version: d.version + 1,
        state: 'draft',
        correlation: i.correlation,
        related: [d.work],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
