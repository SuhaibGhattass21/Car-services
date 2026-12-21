import { createHash } from 'node:crypto'
import type { Authorizer } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { TeamNotFound, teamRefusal } from '../../domain/errors/dispatch.errors'
import {
  teamListing,
  type NewTeam,
  type TeamAvailability,
  type TeamDistrictChange,
  type TeamFilters,
  type TeamMemberAdd,
} from '../../domain/rules/team.rules'
import type { TeamOutcome, TeamPort } from '../ports/team.port'

/** Operations builds and steers field teams. Teams are shared, so any granted scope covers all of them. */
export class TeamService {
  constructor(
    private readonly store: TeamPort,
    private readonly auth: Authorizer,
  ) {}
  private async allowed(actor: Actor, operation: string) {
    const s = actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    if (s.length === 0) throw new RoleDenied()
  }
  private ctx(actor: Actor, operation: string, parts: unknown[], key: string, correlation: string) {
    return {
      principal: actor.principal,
      key,
      correlation,
      requestHash: createHash('sha256')
        .update(
          [
            operation,
            actor.principal,
            ...parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))),
          ].join('\n'),
        )
        .digest('hex'),
    }
  }
  private receipt(out: TeamOutcome) {
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw teamRefusal(out.outcome)
  }
  async list(actor: Actor, page: Page, filters: TeamFilters) {
    await this.allowed(actor, 'get_teams')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...t }) => t),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(teamListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    await this.allowed(actor, 'get_teams_id')
    const t = await this.store.find(id)
    if (!t) throw new TeamNotFound()
    return t
  }
  async create(actor: Actor, v: NewTeam, c: { key: string; correlation: string }) {
    await this.allowed(actor, 'post_teams')
    return this.receipt(
      await this.store.create({ value: v, ...this.ctx(actor, 'post_teams', [v], c.key, c.correlation) }),
    )
  }
  async setAvailability(
    actor: Actor,
    id: string,
    version: number,
    v: TeamAvailability,
    c: { key: string; correlation: string },
  ) {
    await this.allowed(actor, 'post_teams_id_availability')
    return this.receipt(
      await this.store.setAvailability({
        id,
        version,
        value: v,
        ...this.ctx(actor, 'post_teams_id_availability', [id, String(version), v], c.key, c.correlation),
      }),
    )
  }
  async setDistrict(
    actor: Actor,
    id: string,
    version: number,
    v: TeamDistrictChange,
    c: { key: string; correlation: string },
  ) {
    await this.allowed(actor, 'post_teams_id_district')
    return this.receipt(
      await this.store.setDistrict({
        id,
        version,
        value: v,
        ...this.ctx(actor, 'post_teams_id_district', [id, String(version), v], c.key, c.correlation),
      }),
    )
  }
  async addMember(
    actor: Actor,
    id: string,
    version: number,
    v: TeamMemberAdd,
    c: { key: string; correlation: string },
  ) {
    await this.allowed(actor, 'post_teams_id_members')
    return this.receipt(
      await this.store.addMember({
        id,
        version,
        value: v,
        ...this.ctx(actor, 'post_teams_id_members', [id, String(version), v], c.key, c.correlation),
      }),
    )
  }
}
