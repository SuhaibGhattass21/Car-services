import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type {
  NewTeam,
  Team,
  TeamAvailability,
  TeamDistrictChange,
  TeamFilters,
  TeamMemberAdd,
} from '../../domain/rules/team.rules'

export type TeamRefusal =
  | 'conflict'
  | 'not_found'
  | 'stale'
  | 'invalid_district'
  | 'duplicate_name'
  | 'unchanged'
  | 'live_dispatch'
  | 'invalid_start'
  | 'district_inactive'
  | 'invalid_staff'
  | 'overlaps'
  | 'schedule_conflict'
export type TeamOutcome = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: TeamRefusal }
type Ctx = { principal: string; key: string; requestHash: string; correlation: string }
export interface TeamPort {
  list(p: Page & { limit: number }, f: TeamFilters): Promise<(Team & { mark: string })[]>
  find(id: string): Promise<Team | null>
  create(i: Ctx & { value: NewTeam }): Promise<TeamOutcome>
  setAvailability(
    i: Ctx & { id: string; version: number; value: TeamAvailability },
  ): Promise<TeamOutcome>
  setDistrict(i: Ctx & { id: string; version: number; value: TeamDistrictChange }): Promise<TeamOutcome>
  addMember(i: Ctx & { id: string; version: number; value: TeamMemberAdd }): Promise<TeamOutcome>
}
