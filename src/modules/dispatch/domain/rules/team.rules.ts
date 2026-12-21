import { TEAM_STATUSES, type TeamStatus } from '../enums/team-status.enum'
import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'

export type Team = {
  id: string
  version: number
  created_at: string
  updated_at: string
  district: string
  name: string
  skills: string[]
  status: TeamStatus
}
export type TeamFilters = { district?: string }
export const TEAM_FILTERS = ['district']
export function teamFiltersOf(q: Record<string, unknown>): TeamFilters {
  const f: TeamFilters = {}
  if (q.district !== undefined) {
    if (typeof q.district !== 'string' || !isUuid(q.district)) throw new InvalidInput()
    f.district = q.district.toLowerCase()
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const teamListing = (f: TeamFilters) => 'teams:' + JSON.stringify([f.district])

const keys = (b: Record<string, unknown>, allowed: string[]) => {
  if (Object.keys(b).some((k) => !allowed.includes(k))) throw new InvalidInput()
}
const record = (body: unknown) => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  return body as Record<string, unknown>
}
const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
const at = (v: unknown) => {
  if (typeof v !== 'string' || !isInstant(v)) throw new InvalidInput()
  return new Date(v).toISOString()
}

export type NewTeam = { district: string; name: string; skills: string[] }
/** Skills are an ordered list of distinct codes. */
export function newTeamOf(body: unknown): NewTeam {
  const b = record(body)
  keys(b, ['district', 'name', 'skills'])
  if (typeof b.name !== 'string' || b.name.trim().length < 1 || b.name.trim().length > 200)
    throw new InvalidInput()
  if (!Array.isArray(b.skills) || b.skills.length > 50) throw new InvalidInput()
  const skills = b.skills.map((s) => {
    if (typeof s !== 'string' || s.trim().length < 1 || s.trim().length > 100) throw new InvalidInput()
    return s.trim()
  })
  if (new Set(skills.map((s) => s.toLowerCase())).size !== skills.length) throw new InvalidInput()
  return { district: id(b.district), name: b.name.trim(), skills }
}

export type TeamAvailability = { status: TeamStatus; reason?: string }
/** Taking a team out of service must say why. */
export function availabilityOf(body: unknown): TeamAvailability {
  const b = record(body)
  keys(b, ['status', 'reason'])
  if (!(TEAM_STATUSES as readonly string[]).includes(b.status as string)) throw new InvalidInput()
  const v: TeamAvailability = { status: b.status as TeamStatus }
  if (b.reason !== undefined) {
    if (typeof b.reason !== 'string' || b.reason.trim().length < 1 || b.reason.length > 1000)
      throw new InvalidInput()
    v.reason = b.reason.trim()
  }
  if (v.status === 'unavailable' && !v.reason) throw new InvalidInput()
  return v
}

export type TeamDistrictChange = { district: string; starts: string }
export function districtChangeOf(body: unknown): TeamDistrictChange {
  const b = record(body)
  keys(b, ['district', 'starts'])
  return { district: id(b.district), starts: at(b.starts) }
}

export type TeamMemberAdd = { staff: string; starts: string; ends?: string }
export function memberAddOf(body: unknown): TeamMemberAdd {
  const b = record(body)
  keys(b, ['staff', 'starts', 'ends'])
  const v: TeamMemberAdd = { staff: id(b.staff), starts: at(b.starts) }
  if (b.ends !== undefined) {
    v.ends = at(b.ends)
    if (Date.parse(v.ends) <= Date.parse(v.starts)) throw new InvalidInput()
  }
  return v
}
