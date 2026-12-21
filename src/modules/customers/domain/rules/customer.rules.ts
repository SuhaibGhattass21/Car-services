import type { CustomerSource } from '../enums/customer-source.enum'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

/** Proposed. How long after the customer finished the code that Customer Service may link it. */
export const PROOF_MINUTES = 30
export type Customer = {
  id: string
  version: number
  created_at: string
  updated_at: string
  actor: string
  full_name: string
  source: CustomerSource
  registered_at: string
}
export type CustomerFilters = { actor?: string }
export type NewCustomer = { full_name: string; phone: string; email?: string; challenge_id: string }
export type Deactivation = { case_id: string }
export type Contact = { id: string; full_name: string; phone?: string; email?: string }

const strict = (body: unknown, keys: string[]) => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !keys.includes(k))) throw new InvalidInput()
  return b
}
const uuid = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
export function newCustomerOf(body: unknown): NewCustomer {
  const b = strict(body, ['full_name', 'phone', 'email', 'challenge_id'])
  if (typeof b.full_name !== 'string' || b.full_name.trim().length < 1 || b.full_name.length > 200)
    throw new InvalidInput()
  if (typeof b.phone !== 'string' || !/^\+[1-9][0-9]{6,14}$/.test(b.phone)) throw new InvalidInput()
  const c: NewCustomer = {
    full_name: b.full_name.trim(),
    phone: b.phone,
    challenge_id: uuid(b.challenge_id),
  }
  if (b.email !== undefined) {
    if (
      typeof b.email !== 'string' ||
      b.email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email)
    )
      throw new InvalidInput()
    c.email = b.email.trim().toLowerCase()
  }
  return c
}
export function deactivationOf(body: unknown): Deactivation {
  return { case_id: uuid(strict(body, ['case_id']).case_id) }
}
export function customerFiltersOf(q: Record<string, unknown>): CustomerFilters {
  return q.actor === undefined ? {} : { actor: uuid(q.actor) }
}
/** Cursors are bound to the filters of the listing they came from. */
export const customerListing = (f: CustomerFilters) => 'customers:' + JSON.stringify([f.actor])
