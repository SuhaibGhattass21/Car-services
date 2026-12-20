import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { TemplateOutcome, TemplatePort } from '../../application/ports/template.port'

type Refusal = Exclude<TemplateOutcome['outcome'], 'done' | 'replay' | 'invalid' | 'in_use'>
const stop = (outcome: Refusal) => new Stop<TemplateOutcome>({ outcome } as TemplateOutcome)
const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `id,version,kind,code,revision,rules,state,${T('created_at')} created_at,${T('updated_at')} updated_at`
// A service uses a template as its workflow or form, or through the condition form of its diagnosis or QC.
const USES = `(s.workflow=$1::uuid OR s.intake=$1::uuid OR s.diagnosis=$1::uuid OR s.qc=$1::uuid
 OR EXISTS (select 1 from template ct where ct.id IN (s.diagnosis,s.qc) AND ct.rules->>'condition_form'=$1::uuid::text))`
const LIVE_TASK = `k.state IN ('queued','claimed','submitted','returned')`

/** What would stop a draft from being frozen. Empty when it can be published. */
async function problems(m: EntityManager, t: Record<string, any>) {
  const out: string[] = []
  const rules = t.rules as {
    steps?: { department: string }[]
    condition_form?: string
    minimum_photos?: number
  }
  if (t.kind === 'workflow') {
    if (!rules.steps?.length) out.push('no steps')
    else {
      const ids = [...new Set(rules.steps.map((s) => s.department))]
      const live = await m.query(`select id from department where id=any($1) AND active`, [ids])
      if (live.length !== ids.length) out.push('a step department is inactive')
    }
    return out
  }
  const qs = (await m.query(
    `select code,position,kind,options,condition from question where template=$1`,
    [t.id],
  )) as { code: string; position: number; kind: string; options: string[] | null; condition: any }[]
  if (qs.length === 0) out.push('no questions')
  const byCode = new Map(qs.map((q) => [q.code, q]))
  for (const q of qs) {
    if (q.kind === 'choice' && (q.options?.length ?? 0) < 2) out.push(`${q.code} needs options`)
    const c = q.condition as { question_code: string; values?: string[] } | null
    if (!c) continue
    const ref = byCode.get(c.question_code)
    if (!ref || ref.position >= q.position) out.push(`${q.code} depends on a missing or later question`)
    else if (ref.kind === 'choice' && c.values?.some((v) => !ref.options?.includes(v)))
      out.push(`${q.code} depends on an option that does not exist`)
  }
  if (rules.minimum_photos && !qs.some((q) => q.kind === 'photo'))
    out.push('minimum photos but no photo question')
  if (rules.condition_form) {
    const f = (
      await m.query(`select state from template where id=$1 AND kind='condition'`, [
        rules.condition_form,
      ])
    )[0]
    if (f?.state !== 'published') out.push('the condition form is not published')
  }
  return out
}

export class TemplateRepository implements TemplatePort {
  constructor(private readonly db: DataSource) {}
  async list(p: Parameters<TemplatePort['list']>[0], f: Parameters<TemplatePort['list']>[1]) {
    return this.db.query(
      `select ${COLS},${T('updated_at')} mark from template
 where ($1::text IS NULL OR state=$1)
 AND ($2::timestamptz IS NULL OR updated_at>$2)
 AND ($3::timestamptz IS NULL OR (updated_at,id)>($3,$4::uuid))
 ORDER BY updated_at,id LIMIT $5`,
      [f.state ?? null, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
  }
  async find(id: string) {
    return (await this.db.query(`select ${COLS} from template where id=$1`, [id]))[0] ?? null
  }
  async fields(
    id: string,
    p: Parameters<TemplatePort['fields']>[1],
    self: string,
    r: Parameters<TemplatePort['fields']>[3],
  ) {
    // Without organization scope, only frozen templates, and only for work the caller holds.
    const ok = (
      await this.db.query(
        `select 1 from template t where t.id=$1 AND ($2::boolean OR (t.state<>'draft' AND EXISTS (
 select 1 from task k, staff me where me.actor=$5 AND ${LIVE_TASK}
 AND (($4::boolean AND k.owner=me.id) OR ($3::boolean AND k.department=me.department))
 AND EXISTS (select 1 from service s join request_item ri on ri.service=s.id where ${USES} AND (
   (k.request IS NOT NULL AND ri.request=k.request)
   OR (k.job IS NOT NULL AND ri.request=(select request from job where id=k.job))
   OR (k.work IS NOT NULL AND ri.id=(select item from work_order where id=k.work)))))))`,
        [id, r.all, r.department, r.assigned, self],
      )
    )[0]
    if (!ok) return null
    const rows = await this.db.query(
      `select q.id,q.code,q.position,q.label_en,q.label_ar,q.kind,q.options,q.condition,q.required,q.critical,${T('q.updated_at')} mark
 from question q where q.template=$1
 AND ($2::timestamptz IS NULL OR q.updated_at>$2)
 AND ($3::timestamptz IS NULL OR (q.updated_at,q.id)>($3,$4::uuid))
 ORDER BY q.updated_at,q.id LIMIT $5`,
      [id, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
    for (const x of rows) for (const k of ['options', 'condition']) if (x[k] === null) delete x[k]
    return rows
  }
  create(i: Parameters<TemplatePort['create']>[0]) {
    return stopping<TemplateOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, 'post_templates', i.key, i.requestHash, i.receipt)
      const v = i.value
      if (v.rules.condition_form) {
        const f = (
          await m.query(`select 1 from template where id=$1 AND kind='condition' AND state<>'retired'`, [
            v.rules.condition_form,
          ])
        )[0]
        if (!f) throw stop('bad_condition_form')
      }
      if (v.rules.steps) {
        const ids = [...new Set(v.rules.steps.map((s) => s.department))]
        const live = await m.query(`select id from department where id=any($1) AND active`, [ids])
        if (live.length !== ids.length) throw stop('bad_department')
      }
      // The table has a unique key, but the refusal should be ours, so the check is serialized here.
      await m.query(`select pg_advisory_xact_lock(hashtext('post_templates'))`)
      if (
        (
          await m.query(`select 1 from template where kind=$1 AND code=$2 AND revision=$3`, [
            v.kind,
            v.code,
            v.revision,
          ])
        )[0]
      )
        throw stop('duplicate')
      await m.query(
        `insert into template(id,kind,code,revision,rules,state) values($1,$2,$3,$4,$5::jsonb,'draft')`,
        [i.id, v.kind, v.code, v.revision, JSON.stringify(v.rules)],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'template_create','template',$3,$4,$5,now())`,
        [randomUUID(), i.actor, i.id, JSON.stringify(v), i.correlation],
      )
      return { outcome: 'done', receipt: i.receipt }
    })
  }
  change(i: Parameters<TemplatePort['change']>[0]) {
    const scope = i.action === 'publish' ? 'post_templates_id_publish' : 'post_templates_id_retire'
    return stopping<TemplateOutcome>(this.db, async (m) => {
      const t = (await m.query(`select * from template where id=$1 for update`, [i.id]))[0]
      if (!t) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (t.version !== i.version) throw stop('stale')
      if (i.action === 'publish') {
        if (t.state !== 'draft') throw stop('invalid_state')
        const found = await problems(m, t)
        if (found.length) throw new Stop<TemplateOutcome>({ outcome: 'invalid', problems: found })
      } else {
        if (t.state === 'retired') throw stop('invalid_state')
        // A template that live services or other live templates rely on cannot be withdrawn.
        const users = [
          ...(
            await m.query(
              `select 'service '||s.code||' r'||s.revision n from service s where s.active AND ${USES}`,
              [i.id],
            )
          ).map((r: { n: string }) => r.n),
          ...(
            await m.query(
              `select 'template '||c.code||' r'||c.revision n from template c
 where c.state<>'retired' AND c.rules->>'condition_form'=$1::uuid::text`,
              [i.id],
            )
          ).map((r: { n: string }) => r.n),
        ]
        if (users.length) throw new Stop<TemplateOutcome>({ outcome: 'in_use', users })
      }
      const to = i.action === 'publish' ? 'published' : 'retired'
      const [upd] = (await m.query(
        `update template set state=$2,updated_at=now(),version=version+1 where id=$1 returning version,state`,
        [i.id, to],
      )) as [{ version: number; state: string }[], number]
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,reason,correlation,occurred)
 values($1,$2,$3,'template',$4,$5,$6,$7,$8,now())`,
        [
          randomUUID(),
          i.actor,
          'template_' + i.action,
          i.id,
          JSON.stringify({ state: t.state }),
          JSON.stringify({ state: to }),
          i.reason,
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
