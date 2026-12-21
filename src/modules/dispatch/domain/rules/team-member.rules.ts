import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'

export type TeamMember = {
  id: string
  version: number
  created_at: string
  updated_at: string
  team: string
  staff: string
  starts: string
  ends?: string
}
export type TeamMemberFilters = { team?: string; staff?: string }
export const TEAM_MEMBER_FILTERS = ['team', 'staff']
export function teamMemberFiltersOf(q: Record<string, unknown>): TeamMemberFilters {
  const f: TeamMemberFilters = {}
  for (const k of ['team', 'staff'] as const)
    if (q[k] !== undefined) {
      if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
      f[k] = (q[k] as string).toLowerCase()
    }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const teamMemberListing = (f: TeamMemberFilters) =>
  'team-members:' + JSON.stringify([f.team, f.staff])

export type NewTeamMember = { team: string; staff: string; starts: string; ends?: string }
/** A membership is a period; open-ended until an end is set. */
export function newTeamMemberOf(body: unknown): NewTeamMember {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['team', 'staff', 'starts', 'ends'].includes(k)))
    throw new InvalidInput()
  const id = (v: unknown) => {
    if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
    return v.toLowerCase()
  }
  const at = (v: unknown) => {
    if (typeof v !== 'string' || !isInstant(v)) throw new InvalidInput()
    return new Date(v).toISOString()
  }
  const v: NewTeamMember = { team: id(b.team), staff: id(b.staff), starts: at(b.starts) }
  if (b.ends !== undefined) {
    v.ends = at(b.ends)
    if (Date.parse(v.ends) <= Date.parse(v.starts)) throw new InvalidInput()
  }
  return v
}
