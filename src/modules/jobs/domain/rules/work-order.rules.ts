import { WORK_ORDER_STATES } from '../enums/work-order-state.enum'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export type WorkOrder = {
  id: string
  version: number
  created_at: string
  updated_at: string
  ref: string
  job: string
  item: string
  workshop?: string
  correction_of?: string
  failed_qc?: string
  scope: string
  due?: string
  notes?: string
  state: string
}
const KEYS = ['job', 'item', 'workshop', 'correction_of', 'failed_qc'] as const
export type WorkOrderFilters = Partial<Record<(typeof KEYS)[number], string>> & { state?: string }
export const WORK_ORDER_FILTERS: string[] = [...KEYS, 'state']
export function workOrderFiltersOf(q: Record<string, unknown>): WorkOrderFilters {
  const f: WorkOrderFilters = {}
  for (const k of KEYS)
    if (q[k] !== undefined) {
      if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
      f[k] = (q[k] as string).toLowerCase()
    }
  if (q.state !== undefined) {
    if (typeof q.state !== 'string' || !(WORK_ORDER_STATES as readonly string[]).includes(q.state))
      throw new InvalidInput()
    f.state = q.state
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const workOrderListing = (f: WorkOrderFilters) =>
  'work-orders:' + JSON.stringify(WORK_ORDER_FILTERS.map((k) => f[k as keyof WorkOrderFilters]))
