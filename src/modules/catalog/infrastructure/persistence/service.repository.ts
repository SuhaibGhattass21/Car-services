import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { ServiceOutcome, ServicePort } from '../../application/ports/service.port'
import { SERVICE_REFS } from '../../domain/rules/service-admin.rules'

type Refusal = Exclude<ServiceOutcome['outcome'], 'done' | 'replay' | 'not_ready'>
const stop = (outcome: Refusal) => new Stop<ServiceOutcome>({ outcome } as ServiceOutcome)
const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `id,version,code,revision,category,name_en,name_ar,description_en,description_ar,priority,methods,price_mode,low,high,minutes,workflow,intake,diagnosis,qc,pricing,active,${T('created_at')} created_at,${T('updated_at')} updated_at`
const shape = (r: Record<string, unknown>) => {
  for (const k of ['low', 'high', 'minutes', 'diagnosis']) if (r[k] === null) delete r[k]
  // bigint columns arrive as strings. The contract wants integers.
  for (const k of ['low', 'high']) if (typeof r[k] === 'string') r[k] = Number(r[k])
  return r as never
}
/** What stands between a service and the shelf. Empty when it is ready. */
async function gaps(m: EntityManager, s: Record<string, string | null>) {
  const missing: string[] = []
  if (
    !(
      await m.query(`select 1 from lookup where id=$1 AND family='category' AND active`, [s.category])
    )[0]
  )
    missing.push('category')
  for (const [field, kind] of [
    ['workflow', 'workflow'],
    ['intake', 'intake'],
    ['diagnosis', 'diagnosis'],
    ['qc', 'qc'],
  ] as const) {
    if (!s[field]) continue
    if (
      !(
        await m.query(`select 1 from template where id=$1 AND kind=$2 AND state='published'`, [
          s[field],
          kind,
        ])
      )[0]
    )
      missing.push(`published ${field}`)
  }
  if (
    !(
      await m.query(
        `select 1 from policy where id=$1 AND state='approved' AND effective_at IS NOT NULL AND effective_at<=now()`,
        [s.pricing],
      )
    )[0]
  )
    missing.push('effective pricing')
  return missing
}

export class ServiceRepository implements ServicePort {
  constructor(private readonly db: DataSource) {}
  async list(p: Parameters<ServicePort['list']>[0], f: Parameters<ServicePort['list']>[1]) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from service
 where ($1::uuid IS NULL OR category=$1) AND ($2::uuid IS NULL OR workflow=$2) AND ($3::uuid IS NULL OR intake=$3)
 AND ($4::uuid IS NULL OR diagnosis=$4) AND ($5::uuid IS NULL OR qc=$5) AND ($6::uuid IS NULL OR pricing=$6)
 AND ($7::timestamptz IS NULL OR updated_at>$7)
 AND ($8::timestamptz IS NULL OR (updated_at,id)>($8,$9::uuid))
 ORDER BY updated_at,id LIMIT $10`,
      [
        ...SERVICE_REFS.map((k) => f[k] ?? null),
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string) {
    const r = (await this.db.query(`select ${COLS} from service where id=$1`, [id]))[0]
    return r ? shape(r) : null
  }
  create(i: Parameters<ServicePort['create']>[0]) {
    return stopping<ServiceOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, 'post_services', i.key, i.requestHash, i.receipt)
      const v = i.value
      if (
        !(
          await m.query(`select 1 from lookup where id=$1 AND family='category' AND active`, [
            v.category,
          ])
        )[0]
      )
        throw stop('bad_category')
      // TemplatePort must be the right kind and not retired. Drafts are fine until activation.
      for (const [field, kind] of [
        ['workflow', 'workflow'],
        ['intake', 'intake'],
        ['diagnosis', 'diagnosis'],
        ['qc', 'qc'],
      ] as const) {
        const id = v[field]
        if (!id) continue
        if (
          !(
            await m.query(`select 1 from template where id=$1 AND kind=$2 AND state<>'retired'`, [
              id,
              kind,
            ])
          )[0]
        )
          throw stop(`bad_${field}`)
      }
      // Only a price policy can price a service.
      if (
        !(
          await m.query(
            `select 1 from policy where id=$1 AND state<>'retired' AND "values" ? 'fixed_minor'`,
            [v.pricing],
          )
        )[0]
      )
        throw stop('bad_pricing')
      await m.query(`select pg_advisory_xact_lock(hashtext('post_services'))`)
      if (
        (await m.query(`select 1 from service where code=$1 AND revision=$2`, [v.code, v.revision]))[0]
      )
        throw stop('duplicate')
      await m.query(
        `insert into service(id,code,revision,category,name_en,name_ar,description_en,description_ar,priority,methods,price_mode,low,high,minutes,workflow,intake,diagnosis,qc,pricing,active)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13,$14,$15,$16,$17,$18,$19,false)`,
        [
          i.id,
          v.code,
          v.revision,
          v.category,
          v.name_en,
          v.name_ar,
          v.description_en,
          v.description_ar,
          v.priority,
          JSON.stringify(v.methods),
          v.price_mode,
          v.low ?? null,
          v.high ?? null,
          v.minutes ?? null,
          v.workflow,
          v.intake,
          v.diagnosis ?? null,
          v.qc,
          v.pricing,
        ],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'service_create','service',$3,$4,$5,now())`,
        [randomUUID(), i.actor, i.id, JSON.stringify(v), i.correlation],
      )
      return { outcome: 'done', receipt: i.receipt }
    })
  }
  change(i: Parameters<ServicePort['change']>[0]) {
    const scope = i.action === 'activate' ? 'post_services_id_activate' : 'post_services_id_retire'
    return stopping<ServiceOutcome>(this.db, async (m) => {
      const s = (await m.query(`select * from service where id=$1 for update`, [i.id]))[0]
      if (!s) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (s.version !== i.version) throw stop('stale')
      // Activating needs an inactive service, retiring needs an active one.
      if (s.active === (i.action === 'activate')) throw stop('invalid_state')
      if (i.action === 'activate') {
        const missing = await gaps(m, s)
        if (missing.length) throw new Stop<ServiceOutcome>({ outcome: 'not_ready', missing })
      }
      const [upd] = (await m.query(
        `update service set active=$2,updated_at=now(),version=version+1 where id=$1 returning version,active`,
        [i.id, i.action === 'activate'],
      )) as [{ version: number; active: boolean }[], number]
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,reason,correlation,occurred)
 values($1,$2,$3,'service',$4,$5,$6,$7,$8,now())`,
        [
          randomUUID(),
          i.actor,
          'service_' + i.action,
          i.id,
          JSON.stringify({ active: s.active }),
          JSON.stringify({ active: upd[0].active }),
          i.reason,
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: i.id,
        version: upd[0].version,
        state: upd[0].active ? 'active' : 'inactive',
        correlation: i.correlation,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
