import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'
import { MAX_SERVICES } from './emergency.rules'

export type Classification = { district: string; hazard: boolean; service_ids: string[]; note: string }
const uuid = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
/** Customer Service names the district, whether it is hazardous, the services and a note. */
export function classificationOf(body: unknown): Classification {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['district', 'hazard', 'service_ids', 'note'].includes(k)))
    throw new InvalidInput()
  if (typeof b.hazard !== 'boolean') throw new InvalidInput()
  if (!Array.isArray(b.service_ids) || b.service_ids.length < 1 || b.service_ids.length > MAX_SERVICES)
    throw new InvalidInput()
  const services = b.service_ids.map(uuid)
  if (new Set(services).size !== services.length) throw new InvalidInput()
  if (typeof b.note !== 'string' || b.note.trim().length < 1 || b.note.length > 1000)
    throw new InvalidInput()
  return { district: uuid(b.district), hazard: b.hazard, service_ids: services, note: b.note.trim() }
}
