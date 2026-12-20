import { InvalidInput } from '../../identity/domain/credentials'
import { MAX_DELEGATE_NAME } from './delegation'

export type RequestDelegation = {
  name: string
  phone: string
  can_request: boolean
  pickup: boolean
  collection: boolean
}
export function requestDelegationOf(body: unknown): RequestDelegation {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  const keys = ['name', 'phone', 'can_request', 'pickup', 'collection']
  if (Object.keys(b).some((k) => !keys.includes(k)) || keys.some((k) => b[k] === undefined))
    throw new InvalidInput()
  if (typeof b.name !== 'string' || b.name.trim().length < 1 || b.name.length > MAX_DELEGATE_NAME)
    throw new InvalidInput()
  if (typeof b.phone !== 'string' || !/^\+[1-9][0-9]{6,14}$/.test(b.phone)) throw new InvalidInput()
  for (const k of ['can_request', 'pickup', 'collection'])
    if (typeof b[k] !== 'boolean') throw new InvalidInput()
  return {
    name: b.name.trim(),
    phone: b.phone,
    can_request: b.can_request as boolean,
    pickup: b.pickup as boolean,
    collection: b.collection as boolean,
  }
}
