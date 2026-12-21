import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'
import type { SignatureCapacity } from '../enums/signature-capacity.enum'

/** One person's confirmation of a sealed packet's digest. */
export type Signature = {
  id: string
  version: number
  created_at: string
  updated_at: string
  handover: string
  signer?: string
  party: string
  capacity: SignatureCapacity
  proof: string
  digest: string
  signed_at: string
}
export const SIGNATURE_FILTERS = ['handover', 'signer', 'proof']
export type SignatureFilters = { handover?: string; signer?: string; proof?: string }
export function signatureFiltersOf(q: Record<string, unknown>): SignatureFilters {
  const f: SignatureFilters = {}
  for (const k of ['handover', 'signer', 'proof'] as const) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const signatureListing = (f: SignatureFilters) =>
  'signatures:' + JSON.stringify([f.handover, f.signer, f.proof])
