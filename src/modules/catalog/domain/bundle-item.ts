import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

export type NewBundleItem = { bundle: string; service: string }
export type BundleItem = NewBundleItem & {
  id: string
  version: number
  created_at: string
  updated_at: string
}
export type BundleItemFilters = { bundle?: string; service?: string }

/** The lookup family that holds bundles. */
export const BUNDLE_FAMILY = 'bundle'
const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
export function bundleItemOf(body: unknown): NewBundleItem {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => k !== 'bundle' && k !== 'service')) throw new InvalidInput()
  return { bundle: id(b.bundle), service: id(b.service) }
}
export function bundleItemFiltersOf(q: Record<string, unknown>): BundleItemFilters {
  const f: BundleItemFilters = {}
  for (const k of ['bundle', 'service'] as const) if (q[k] !== undefined) f[k] = id(q[k])
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const bundleItemListing = (f: BundleItemFilters) =>
  'bundle-items:' + JSON.stringify([f.bundle, f.service])
