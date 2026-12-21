import { createHash } from 'node:crypto'
import type { Authorizer } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { createTeamMemberRefusal, TeamMemberNotFound } from '../../domain/errors/dispatch.errors'
import {
  teamMemberListing,
  type NewTeamMember,
  type TeamMemberFilters,
} from '../../domain/rules/team-member.rules'
import type { TeamMemberPort } from '../ports/team-member.port'

/** Operations decides who works on which team, and when. Rosters are shared, so any granted scope covers all of them. */
export class TeamMemberService {
  constructor(
    private readonly store: TeamMemberPort,
    private readonly auth: Authorizer,
  ) {}
  private async allowed(actor: Actor, operation: string) {
    const s = actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    if (s.length === 0) throw new RoleDenied()
  }
  async list(actor: Actor, page: Page, filters: TeamMemberFilters) {
    await this.allowed(actor, 'get_team_members')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...m }) => m),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(teamMemberListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    await this.allowed(actor, 'get_team_members_id')
    const m = await this.store.find(id)
    if (!m) throw new TeamMemberNotFound()
    return m
  }
  async create(actor: Actor, v: NewTeamMember, ctx: { key: string; correlation: string }) {
    await this.allowed(actor, 'post_team_members')
    const out = await this.store.create({
      value: v,
      principal: actor.principal,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_team_members', actor.principal, JSON.stringify(v)].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw createTeamMemberRefusal(out.outcome)
  }
}
