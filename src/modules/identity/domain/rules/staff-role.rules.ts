import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'

export type NewStaffRole = { staff: string; role: string; starts: string; ends?: string }
export type StaffRole = NewStaffRole & {
  id: string
  version: number
  created_at: string
  updated_at: string
}
export function staffRoleOf(body: unknown): NewStaffRole {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['staff', 'role', 'starts', 'ends'].includes(k)))
    throw new InvalidInput()
  if (typeof b.staff !== 'string' || !isUuid(b.staff)) throw new InvalidInput()
  if (typeof b.role !== 'string' || !isUuid(b.role)) throw new InvalidInput()
  if (typeof b.starts !== 'string' || !isInstant(b.starts)) throw new InvalidInput()
  if (b.ends !== undefined && !(typeof b.ends === 'string' && isInstant(b.ends)))
    throw new InvalidInput()
  const starts = new Date(b.starts).toISOString(),
    ends = b.ends === undefined ? undefined : new Date(b.ends as string).toISOString()
  if (ends !== undefined && ends <= starts) throw new InvalidInput()
  return { staff: b.staff.toLowerCase(), role: b.role.toLowerCase(), starts, ends }
}
/** Where the assignment stands relative to a moment. */
export const stateAt = (r: { starts: string; ends?: string }, now = new Date().toISOString()) =>
  r.starts > now ? 'scheduled' : r.ends !== undefined && r.ends <= now ? 'ended' : 'active'
