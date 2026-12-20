import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

export type Reclassification = { item: string; service: string; reason: string }
export function reclassifyOf(body: unknown): Reclassification {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['item', 'service', 'reason'].includes(k))) throw new InvalidInput()
  for (const k of ['item', 'service'])
    if (typeof b[k] !== 'string' || !isUuid(b[k] as string)) throw new InvalidInput()
  if (typeof b.reason !== 'string' || b.reason.trim().length < 1 || b.reason.length > 1000)
    throw new InvalidInput()
  return {
    item: (b.item as string).toLowerCase(),
    service: (b.service as string).toLowerCase(),
    reason: b.reason.trim(),
  }
}
