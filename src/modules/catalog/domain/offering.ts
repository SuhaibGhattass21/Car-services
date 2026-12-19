import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

export type Vehicle = { make?: string; model?: string; year?: number }
export type Offering = {
  id: string
  code: string
  category: string
  name_en: string
  name_ar: string
  description_en: string
  description_ar: string
  priority: 'emergency' | 'scheduled' | 'either'
  methods: string[]
  price_mode: 'fixed' | 'range' | 'review'
  low?: number
  high?: number
  minutes?: number
  intake: string
}
export type IntakeQuestion = {
  id: string
  code: string
  label_en: string
  label_ar: string
  position: number
  kind: 'text' | 'number' | 'choice' | 'boolean' | 'photo' | 'date' | 'location'
  required: boolean
  options?: string[]
  condition?: Record<string, unknown>
}

/** The vehicle a customer is asking about. A model or year only makes sense with a make. */
export function vehicleOf(q: Record<string, unknown>): Vehicle {
  const v: Vehicle = {}
  for (const k of ['make', 'model'] as const) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    v[k] = (q[k] as string).toLowerCase()
  }
  if (q.year !== undefined) {
    if (typeof q.year !== 'string' || !/^\d{1,4}$/.test(q.year)) throw new InvalidInput()
    v.year = Number(q.year)
  }
  if (!v.make && (v.model || v.year !== undefined)) throw new InvalidInput()
  return v
}
/** Cursors are bound to the vehicle of the listing they came from. */
export const offeringListing = (v: Vehicle) => 'catalog:' + JSON.stringify([v.make, v.model, v.year])
export const questionListing = (service: string) => 'catalog-questions:' + service
