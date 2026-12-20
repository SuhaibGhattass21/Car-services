import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

export const MAX_LINKED_SERVICES = 10
export type NewLinked = { service_ids: string[]; reason: string }
export function linkedOf(body: unknown): NewLinked {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['service_ids', 'reason'].includes(k))) throw new InvalidInput()
  if (
    !Array.isArray(b.service_ids) ||
    b.service_ids.length < 1 ||
    b.service_ids.length > MAX_LINKED_SERVICES
  )
    throw new InvalidInput()
  const ids = b.service_ids.map((s) => {
    if (typeof s !== 'string' || !isUuid(s)) throw new InvalidInput()
    return s.toLowerCase()
  })
  if (new Set(ids).size !== ids.length) throw new InvalidInput()
  if (typeof b.reason !== 'string' || b.reason.trim().length < 1 || b.reason.length > 2000)
    throw new InvalidInput()
  return { service_ids: ids, reason: b.reason.trim() }
}
