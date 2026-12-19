import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

export const POLICY_STATES = ['draft', 'approved', 'retired'] as const
export type PolicyState = (typeof POLICY_STATES)[number]
export type PricePolicy = {
  fixed_minor: number
  minimum_minor: number
  rate: number
  eligible_components: string[]
  rounding_method: string
}
export type PolicyConfig = { schema_version: number; settings: Record<string, unknown> }
export type PolicyValues = PricePolicy | PolicyConfig
export type NewPolicy = {
  family: string
  scope: string
  revision: number
  values: PolicyValues
  effective_at?: string
}
export type PolicyRecord = NewPolicy & {
  id: string
  version: number
  created_at: string
  updated_at: string
  approved_by?: string
  state: PolicyState
}
export type PolicyFilters = { approved_by?: string; state?: PolicyState }

export const MAX_SETTINGS_BYTES = 64 * 1024
const only = (v: unknown, keys: string[]) => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new InvalidInput()
  const r = v as Record<string, unknown>
  if (Object.keys(r).some((k) => !keys.includes(k))) throw new InvalidInput()
  return r
}
const text = (v: unknown, max: number) => {
  if (typeof v !== 'string') throw new InvalidInput()
  const t = v.trim()
  if (t.length < 1 || t.length > max) throw new InvalidInput()
  return t
}
const minor = (v: unknown) => {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) throw new InvalidInput()
  return v
}
const instant = (v: unknown) => {
  if (
    typeof v !== 'string' ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,6})?(Z|[+-]\d\d:\d\d)$/.test(v) ||
    !Number.isFinite(Date.parse(v))
  )
    throw new InvalidInput()
  return new Date(v).toISOString()
}
/** Prices are whole minor units and a rate with at most eight decimals. */
export function isPrice(v: unknown): v is PricePolicy {
  return typeof v === 'object' && v !== null && 'fixed_minor' in v
}
export function valuesOf(raw: unknown): PolicyValues {
  if (typeof raw === 'object' && raw !== null && 'settings' in raw) {
    const r = only(raw, ['schema_version', 'settings'])
    if (
      typeof r.schema_version !== 'number' ||
      !Number.isInteger(r.schema_version) ||
      r.schema_version < 0
    )
      throw new InvalidInput()
    if (typeof r.settings !== 'object' || r.settings === null || Array.isArray(r.settings))
      throw new InvalidInput()
    if (Buffer.byteLength(JSON.stringify(r.settings)) > MAX_SETTINGS_BYTES) throw new InvalidInput()
    return { schema_version: r.schema_version, settings: r.settings as Record<string, unknown> }
  }
  const r = only(raw, ['fixed_minor', 'minimum_minor', 'rate', 'eligible_components', 'rounding_method'])
  if (typeof r.rate !== 'number' || !Number.isFinite(r.rate) || r.rate < 0) throw new InvalidInput()
  if (Math.abs(Math.round(r.rate * 1e8) / 1e8 - r.rate) > 1e-12) throw new InvalidInput()
  if (!Array.isArray(r.eligible_components) || r.eligible_components.length > 200)
    throw new InvalidInput()
  const parts = r.eligible_components.map((c) => text(c, 64))
  if (new Set(parts).size !== parts.length) throw new InvalidInput()
  return {
    fixed_minor: minor(r.fixed_minor),
    minimum_minor: minor(r.minimum_minor),
    rate: r.rate,
    eligible_components: parts,
    rounding_method: text(r.rounding_method, 64),
  }
}
export function policyOf(body: unknown): NewPolicy {
  const b = only(body, ['family', 'scope', 'revision', 'values', 'effective_at'])
  if (
    typeof b.revision !== 'number' ||
    !Number.isInteger(b.revision) ||
    b.revision < 0 ||
    b.revision > 2147483647
  )
    throw new InvalidInput()
  const v: NewPolicy = {
    family: text(b.family, 100),
    scope: text(b.scope, 200),
    revision: b.revision,
    values: valuesOf(b.values),
  }
  if (b.effective_at !== undefined) v.effective_at = instant(b.effective_at)
  return v
}
export function decisionOf(body: unknown): { reason: string } {
  return { reason: text(only(body, ['reason']).reason, 500) }
}
export function policyFiltersOf(q: Record<string, unknown>): PolicyFilters {
  const f: PolicyFilters = {}
  if (q.approved_by !== undefined) {
    if (typeof q.approved_by !== 'string' || !isUuid(q.approved_by)) throw new InvalidInput()
    f.approved_by = q.approved_by.toLowerCase()
  }
  if (q.state !== undefined) {
    if (!POLICY_STATES.includes(q.state as PolicyState)) throw new InvalidInput()
    f.state = q.state as PolicyState
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const policyListing = (f: PolicyFilters) => 'policies:' + JSON.stringify([f.approved_by, f.state])
