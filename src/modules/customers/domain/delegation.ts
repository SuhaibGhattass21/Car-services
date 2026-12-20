import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

/** Proposed limits. Not approved policy. */
export const MAX_OPEN_INTENTS = 10
export const MAX_DELEGATE_NAME = 100
export type Preauthorization = {
  vehicle: string
  name: string
  phone: string
  pickup: boolean
  collection: boolean
}
export function preauthorizationOf(body: unknown): Preauthorization {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  const keys = ['vehicle', 'name', 'phone', 'pickup', 'collection']
  if (Object.keys(b).some((k) => !keys.includes(k)) || keys.some((k) => b[k] === undefined))
    throw new InvalidInput()
  if (typeof b.vehicle !== 'string' || !isUuid(b.vehicle)) throw new InvalidInput()
  if (typeof b.name !== 'string' || b.name.trim().length < 1 || b.name.length > MAX_DELEGATE_NAME)
    throw new InvalidInput()
  if (typeof b.phone !== 'string' || !/^\+[1-9][0-9]{6,14}$/.test(b.phone)) throw new InvalidInput()
  if (typeof b.pickup !== 'boolean' || typeof b.collection !== 'boolean') throw new InvalidInput()
  return {
    vehicle: b.vehicle.toLowerCase(),
    name: b.name.trim(),
    phone: b.phone,
    pickup: b.pickup,
    collection: b.collection,
  }
}
