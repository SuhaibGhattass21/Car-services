import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export type QcItemRecord = {
  id: string
  version: number
  created_at: string
  updated_at: string
  report: string
  criterion: string
  result: string
  critical: boolean
  note?: string
  corrective?: string
}
export const QC_ITEM_FILTERS = ['report', 'criterion']
export type QcItemFilters = Partial<Record<'report' | 'criterion', string>>
export function qcItemFiltersOf(q: Record<string, unknown>): QcItemFilters {
  const f: QcItemFilters = {}
  for (const k of QC_ITEM_FILTERS as ('report' | 'criterion')[]) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  return f
}
export const qcItemListing = (f: QcItemFilters) => 'qc-items:' + JSON.stringify([f.report, f.criterion])
