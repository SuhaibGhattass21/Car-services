import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type { NewTeamMember, TeamMember, TeamMemberFilters } from '../../domain/rules/team-member.rules'

export type CreateTeamMemberRefusal = 'conflict' | 'invalid_team' | 'invalid_staff' | 'overlaps'
export type CreateTeamMemberOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: CreateTeamMemberRefusal }
export interface TeamMemberPort {
  list(p: Page & { limit: number }, f: TeamMemberFilters): Promise<(TeamMember & { mark: string })[]>
  find(id: string): Promise<TeamMember | null>
  create(i: {
    value: NewTeamMember
    principal: string
    key: string
    requestHash: string
    correlation: string
  }): Promise<CreateTeamMemberOutcome>
}
