import { InvalidInput } from '../../identity/domain/credentials'
import { isInstant, isUuid } from '../../identity/domain/paging'

export const MAX_SCOPE = 2000
export type NewWorkOrder = { item: string; scope: string; workshop?: string; due?: string }
export function workOrderOf(body: unknown): NewWorkOrder {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['item', 'scope', 'workshop', 'due'].includes(k)))
    throw new InvalidInput()
  if (typeof b.item !== 'string' || !isUuid(b.item)) throw new InvalidInput()
  if (typeof b.scope !== 'string' || b.scope.trim().length < 1 || b.scope.length > MAX_SCOPE)
    throw new InvalidInput()
  const out: NewWorkOrder = { item: b.item.toLowerCase(), scope: b.scope.trim() }
  if (b.workshop !== undefined) {
    if (typeof b.workshop !== 'string' || !isUuid(b.workshop)) throw new InvalidInput()
    out.workshop = b.workshop.toLowerCase()
  }
  if (b.due !== undefined) {
    if (typeof b.due !== 'string' || !isInstant(b.due)) throw new InvalidInput()
    out.due = new Date(b.due).toISOString()
  }
  return out
}
