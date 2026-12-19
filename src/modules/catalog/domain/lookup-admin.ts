import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

export type NewLookup = {
  family: string
  code: string
  parent?: string
  label_en: string
  label_ar: string
  active: boolean
}
export type LookupRecord = NewLookup & {
  id: string
  version: number
  created_at: string
  updated_at: string
}
export type LookupFilters = { parent?: string }

const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
const label = (v: unknown) => {
  if (typeof v !== 'string') throw new InvalidInput()
  const t = v.trim()
  if (t.length < 1 || t.length > 200) throw new InvalidInput()
  return t
}
export function lookupOf(body: unknown): NewLookup {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (
    Object.keys(b).some(
      (k) => !['family', 'code', 'parent', 'label_en', 'label_ar', 'active'].includes(k),
    )
  )
    throw new InvalidInput()
  if (typeof b.family !== 'string' || !/^[a-z][a-z0-9_]{0,39}$/.test(b.family)) throw new InvalidInput()
  if (typeof b.code !== 'string' || !/^[a-z0-9][a-z0-9_.-]{0,63}$/.test(b.code)) throw new InvalidInput()
  if (typeof b.active !== 'boolean') throw new InvalidInput()
  const v: NewLookup = {
    family: b.family,
    code: b.code,
    label_en: label(b.label_en),
    label_ar: label(b.label_ar),
    active: b.active,
  }
  if (b.parent !== undefined) v.parent = id(b.parent)
  return v
}
export function lookupFiltersOf(q: Record<string, unknown>): LookupFilters {
  const f: LookupFilters = {}
  if (q.parent !== undefined) f.parent = id(q.parent)
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const lookupListing = (f: LookupFilters) => 'lookups-admin:' + JSON.stringify([f.parent])
