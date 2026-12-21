import type { DataSource } from 'typeorm'
import type { FieldPort } from '../../application/ports/field.port'
import { BRIEF_STATES, FIELD_WORK_STATES } from '../../domain/rules/field.rules'

const T = (a: string, c: string) =>
  `to_char(${a}.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
// $1 is the caller's principal: a dispatch is theirs when they are its engineer, technician or driver.
const MINE = `(select id from staff where actor=$1) IN (d.engineer,d.technician,d.driver)`
const drop = (r: Record<string, unknown>, keys: string[]) => {
  for (const k of keys) if (r[k] === null) delete r[k]
  return r
}

export class FieldRepository implements FieldPort {
  constructor(private readonly db: DataSource) {}
  async list(p: Parameters<FieldPort['list']>[0], self: string) {
    const rows = await this.db.query(
      `select d.id,d.job,d.origin,d.destination,d.route,${T('d', 'eta')} eta,d.state,${T('d', 'updated_at')} mark
 from dispatch d where ${MINE}
 AND ($2::timestamptz IS NULL OR d.updated_at>$2)
 AND ($3::timestamptz IS NULL OR (d.updated_at,d.id)>($3,$4::uuid))
 ORDER BY d.updated_at,d.id LIMIT $5`,
      [self, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
    return rows.map((r: Record<string, unknown>) => drop(r, ['destination', 'route', 'eta']) as never)
  }
  async brief(id: string, self: string) {
    const r = (
      await this.db.query(
        `select j.id job,r.contact_name contact,r.guest_phone phone,r.issue,r.hazard,
 v.make,v.model,v.model_year,v.plate,
 coalesce((select jsonb_agg(c) from jsonb_array_elements_text(d.readiness->'checklist') c),'[]'::jsonb) checklist_ids
 from dispatch d join job j on j.id=d.job join request r on r.id=j.request join vehicle v on v.id=r.vehicle
 where d.id=$2 AND ${MINE} AND d.state=any($3)`,
        [self, id, BRIEF_STATES],
      )
    )[0]
    if (!r) return null
    return {
      job: r.job,
      vehicle: { make: r.make, model: r.model, model_year: r.model_year, plate: r.plate },
      contact: r.contact,
      phone: r.phone,
      issue: r.issue,
      hazard: r.hazard,
      checklist_ids: r.checklist_ids,
    }
  }
  async work(id: string, p: Parameters<FieldPort['work']>[1], self: string) {
    const d = (
      await this.db.query(`select d.job from dispatch d where d.id=$2 AND ${MINE} AND d.state=any($3)`, [
        self,
        id,
        BRIEF_STATES,
      ])
    )[0]
    if (!d) return null
    const rows = await this.db.query(
      `select w.id,w.item,w.scope,w.state,${T('w', 'due')} due,${T('w', 'updated_at')} mark
 from work_order w where w.job=$1 AND w.state=any($2)
 AND ($3::timestamptz IS NULL OR w.updated_at>$3)
 AND ($4::timestamptz IS NULL OR (w.updated_at,w.id)>($4,$5::uuid))
 ORDER BY w.updated_at,w.id LIMIT $6`,
      [
        d.job,
        FIELD_WORK_STATES,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map((r: Record<string, unknown>) => drop(r, ['due']) as never)
  }
}
