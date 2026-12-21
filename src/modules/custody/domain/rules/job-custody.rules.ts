import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export type JobCustody = { vehicle: string }
/** The vehicle the job's custody is for. Nothing else is accepted. */
export function jobCustodyOf(body: unknown): JobCustody {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => k !== 'vehicle')) throw new InvalidInput()
  if (typeof b.vehicle !== 'string' || !isUuid(b.vehicle)) throw new InvalidInput()
  return { vehicle: b.vehicle.toLowerCase() }
}
