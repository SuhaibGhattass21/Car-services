import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export type EstimateInput = { work: string; diagnosis?: string; supplier_offers?: string[] }
const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
/** Sending nothing to Finance would be pointless, so a diagnosis or some offers must come with it. */
export function estimateInputOf(body: unknown): EstimateInput {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['work', 'diagnosis', 'supplier_offers'].includes(k)))
    throw new InvalidInput()
  const v: EstimateInput = { work: id(b.work) }
  if (b.diagnosis !== undefined) v.diagnosis = id(b.diagnosis)
  if (b.supplier_offers !== undefined) {
    if (!Array.isArray(b.supplier_offers) || b.supplier_offers.length > 50) throw new InvalidInput()
    const ids = b.supplier_offers.map(id)
    if (new Set(ids).size !== ids.length) throw new InvalidInput()
    v.supplier_offers = ids
  }
  if (v.diagnosis === undefined && !v.supplier_offers?.length) throw new InvalidInput()
  return v
}
