import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export type RequestItem = {
  id: string
  version: number
  created_at: string
  updated_at: string
  request: string
  service: string
  detail?: string
  form?: string
}
export type RequestItemFilters = { request?: string; service?: string; form?: string }
const KEYS = ['request', 'service', 'form'] as const
export function requestItemFiltersOf(q: Record<string, unknown>): RequestItemFilters {
  const f: RequestItemFilters = {}
  for (const k of KEYS)
    if (q[k] !== undefined) {
      if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
      f[k] = (q[k] as string).toLowerCase()
    }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const requestItemListing = (f: RequestItemFilters) =>
  'request-items:' + JSON.stringify(KEYS.map((k) => f[k]))
export const REQUEST_ITEM_FILTERS: string[] = [...KEYS]

/** Cursors of one request's item listing are bound to that request. */
export const itemsOfRequestListing = (request: string) => 'request-items-of:' + request
