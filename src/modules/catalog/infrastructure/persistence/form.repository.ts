import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { FormOutcome, FormReach, FormPort } from '../../application/ports/form.port'
import { fits } from '../../domain/rules/form.rules'

type Refusal = Exclude<FormOutcome['outcome'], 'done' | 'replay'>
const stop = (outcome: Refusal) => new Stop<FormOutcome>({ outcome } as FormOutcome)
type Ctx = { request?: string; job?: string; work?: string; handover?: string; item?: string }

/** Resolves what a form points at, and the request and job they all belong to. Unknown ids are not found. */
async function resolve(
  m: EntityManager,
  c: { request?: string; work?: string; handover?: string; item?: string },
): Promise<Ctx> {
  const out: Ctx = {}
  const requests = new Set<string>(),
    jobs = new Set<string>()
  if (c.request) {
    const r = (await m.query(`select id from request where id=$1`, [c.request]))[0]
    if (!r) throw stop('not_found')
    out.request = r.id
    requests.add(r.id)
  }
  if (c.item) {
    const r = (await m.query(`select id,request from request_item where id=$1`, [c.item]))[0]
    if (!r) throw stop('not_found')
    out.item = r.id
    requests.add(r.request)
  }
  if (c.work) {
    const r = (
      await m.query(
        `select w.id,w.job,j.request from work_order w join job j on j.id=w.job where w.id=$1`,
        [c.work],
      )
    )[0]
    if (!r) throw stop('not_found')
    out.work = r.id
    jobs.add(r.job)
    requests.add(r.request)
  }
  if (c.handover) {
    const r = (
      await m.query(
        `select h.id,h.job,j.request from handover h join job j on j.id=h.job where h.id=$1`,
        [c.handover],
      )
    )[0]
    if (!r) throw stop('not_found')
    out.handover = r.id
    jobs.add(r.job)
    requests.add(r.request)
  }
  if (requests.size > 1 || jobs.size > 1) throw stop('context_mismatch')
  const [request] = [...requests],
    [job] = [...jobs]
  if (request) out.request = request
  if (job) out.job = job
  else if (request) {
    const j = (await m.query(`select id from job where request=$1`, [request]))[0]
    if (j) out.job = j.id
  }
  return out
}
/** May the caller see or write against this context? */
async function inReach(m: EntityManager, reach: FormReach, actor: string, c: Ctx) {
  if (reach.customer) {
    if (c.work || c.handover) return false
    return !!(
      c.request &&
      (
        await m.query(
          `select 1 from request r join customer u on u.id=r.owner where r.id=$1 AND u.actor=$2`,
          [c.request, actor],
        )
      )[0]
    )
  }
  if (reach.all) return true
  return !!(
    await m.query(
      `select 1 from task t, staff s where s.actor=$1
 AND (($2::boolean AND t.owner=s.id) OR ($3::boolean AND t.department=s.department))
 AND ((t.request IS NOT NULL AND t.request=$4) OR (t.job IS NOT NULL AND t.job=$5) OR (t.work IS NOT NULL AND t.work=$6))
 limit 1`,
      [actor, reach.assigned, reach.department, c.request ?? null, c.job ?? null, c.work ?? null],
    )
  )[0]
}
/** Is this the template pinned for the service the work or request is about? */
async function pinned(m: EntityManager, kind: string, template: string, c: Ctx) {
  if (kind === 'condition') return true
  if (kind === 'intake')
    return !!(
      await m.query(
        `select 1 from request_item ri join service s on s.id=ri.service where ri.request=$1 AND s.intake=$2`,
        [c.request, template],
      )
    )[0]
  return !!(
    await m.query(
      `select 1 from work_order w join request_item ri on ri.id=w.item join service s on s.id=ri.service
 where w.id=$1 AND (s.diagnosis=$2 OR s.qc=$2)`,
      [c.work, template],
    )
  )[0]
}

export class FormRepository implements FormPort {
  constructor(private readonly db: DataSource) {}
  create(i: Parameters<FormPort['create']>[0]) {
    return stopping<FormOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, 'post_forms', i.key, i.requestHash, i.receipt)
      const v = i.value
      const t = (await m.query(`select kind,state from template where id=$1`, [v.template]))[0]
      if (!t || t.state !== 'published' || t.kind === 'workflow') throw stop('unknown_template')
      // Customers fill in intake forms for their own requests. Every other form is restricted.
      if (i.reach.customer && (t.kind !== 'intake' || v.work || v.handover)) throw stop('restricted')
      const c = await resolve(m, v)
      if (!(await inReach(m, i.reach, i.actor, c))) throw stop('not_found')
      const need = t.kind === 'intake' ? v.request : t.kind === 'condition' ? v.handover : v.work
      if (!need) throw stop('context_required')
      if (!(await pinned(m, t.kind, v.template, c))) throw stop('template_mismatch')
      if (new Date(v.captured).getTime() > Date.now() + 5 * 60_000) throw stop('future_capture')
      const qs = (await m.query(`select id,kind,required,options from question where template=$1`, [
        v.template,
      ])) as { id: string; kind: string; required: boolean; options: unknown }[]
      const byId = new Map(qs.map((q) => [q.id, q]))
      for (const a of v.answers) {
        const q = byId.get(a.question)
        if (!q || (a.value && !fits(q.kind, q.options, a.value))) throw stop('invalid_answers')
      }
      const given = new Set(v.answers.map((a) => a.question))
      if (qs.some((q) => q.required && !given.has(q.id))) throw stop('invalid_answers')
      await m.query(
        `insert into submission(id,template,request,work,handover,author,captured) values($1,$2,$3,$4,$5,$6,$7)`,
        [i.id, v.template, c.request ?? null, v.work ?? null, v.handover ?? null, i.actor, v.captured],
      )
      for (const a of v.answers)
        await m.query(
          `insert into answer(id,submission,question,status,value,note) values($1,$2,$3,$4,$5::jsonb,$6)`,
          [
            randomUUID(),
            i.id,
            a.question,
            a.status,
            a.value ? JSON.stringify(a.value) : null,
            a.note ?? null,
          ],
        )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'form_submit','submission',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.actor,
          i.id,
          JSON.stringify({ template: v.template, request: c.request, answers: v.answers.length }),
          i.correlation,
        ],
      )
      return { outcome: 'done', receipt: i.receipt }
    })
  }
  link(i: Parameters<FormPort['link']>[0]) {
    return stopping<FormOutcome>(this.db, async (m) => {
      const s = (await m.query(`select * from submission where id=$1 for update`, [i.id]))[0]
      if (!s) throw stop('not_found')
      const mine = s.author === i.actor
      const own = await resolve(m, {
        request: s.request ?? undefined,
        work: s.work ?? undefined,
        handover: s.handover ?? undefined,
      })
      if (!mine && !(await inReach(m, i.reach, i.actor, own))) throw stop('not_found')
      await claimKey<Receipt>(m, 'post_forms_id_link', i.key, i.requestHash, null)
      if (s.version !== i.version) throw stop('stale')
      const v = i.value
      if (i.reach.customer && (v.work || v.handover)) throw stop('restricted')
      if (!s.request) throw stop('context_required')
      const c = await resolve(m, { item: v.item, work: v.work, handover: v.handover })
      // What the caller cannot reach does not exist for them. Only then are the two compared.
      if (!(await inReach(m, i.reach, i.actor, c))) throw stop('not_found')
      if (c.request && c.request !== s.request) throw stop('context_mismatch')
      const t = (await m.query(`select kind from template where id=$1`, [s.template]))[0]
      const changes: string[] = []
      if (v.item) {
        const it = (
          await m.query(
            `select ri.form,s.intake from request_item ri join service s on s.id=ri.service where ri.id=$1 for update of ri`,
            [v.item],
          )
        )[0]
        if (it.intake !== s.template) throw stop('template_mismatch')
        if (it.form && it.form !== i.id) throw stop('already_linked')
        if (!it.form) {
          await m.query(
            `update request_item set form=$2,updated_at=now(),version=version+1 where id=$1`,
            [v.item, i.id],
          )
          changes.push('item')
        }
      }
      if (v.work) {
        if (s.work && s.work !== v.work) throw stop('already_linked')
        if (t.kind !== 'diagnosis' && t.kind !== 'qc') throw stop('template_mismatch')
        if (!(await pinned(m, t.kind, s.template, { work: v.work }))) throw stop('template_mismatch')
        if (!s.work) changes.push('work')
      }
      if (v.handover) {
        if (s.handover && s.handover !== v.handover) throw stop('already_linked')
        if (t.kind !== 'condition') throw stop('template_mismatch')
        if (!s.handover) changes.push('handover')
      }
      let version = s.version as number
      if (changes.includes('work') || changes.includes('handover')) {
        const [upd] = (await m.query(
          `update submission set work=coalesce(work,$2),handover=coalesce(handover,$3),updated_at=now(),version=version+1 where id=$1 returning version`,
          [i.id, v.work ?? null, v.handover ?? null],
        )) as [{ version: number }[], number]
        version = upd[0].version
      }
      if (changes.length)
        await m.query(
          `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'form_link','submission',$3,$4,$5,now())`,
          [randomUUID(), i.actor, i.id, JSON.stringify(v), i.correlation],
        )
      const receipt: Receipt = { id: i.id, version, state: 'linked', correlation: i.correlation }
      await saveReceipt(m, 'post_forms_id_link', i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
