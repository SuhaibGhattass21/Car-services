import { DelegationNotFound } from '../../domain/errors/identity.errors'
import { delegationRefusal } from '../../domain/errors/identity.errors'
import { createHash } from 'node:crypto'
import {
  delegationListing,
  type DelegationFilters,
  type NewDelegation,
} from '../../domain/rules/delegation.rules'
import { encodeCursor, type Page } from '../../../../shared/paging'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { DomainError, RoleDenied } from '../../../../shared/errors'
import { Reach, Delegations } from '../ports/delegation.port'
const sha = (parts: unknown[]) => createHash('sha256').update(parts.join('\n')).digest('hex')

/** Acting-manager delegations. Reads follow the grant's scope; creating needs organization scope. */
export class DelegationService {
  constructor(
    private readonly store: Delegations,
    private readonly auth: Authorizer,
    private readonly now: () => number = Date.now,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<Reach> {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      own: scopes.includes('own'),
    }
    if (!r.all && !r.department && !r.own) throw new RoleDenied()
    return r
  }
  async list(actor: Actor, page: Page, filters: DelegationFilters) {
    const r = await this.reach(actor, 'get_delegations')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...d }) => d),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(delegationListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_delegations_id')
    const d = await this.store.find(id, actor.principal, r)
    if (!d) throw new DelegationNotFound()
    return d
  }
  async create(actor: Actor, v: NewDelegation, ctx: { key: string; id: string; correlation: string }) {
    const r = await this.reach(actor, 'post_delegations')
    if (!r.all) throw new RoleDenied()
    // A delegation that has already ended would never act, so it is refused rather than stored.
    if (Date.parse(v.ends) <= this.now())
      throw new DomainError('invalid', 'PERIOD_ENDED', 'The delegation period has already ended')
    const out = await this.store.create({
      value: v,
      id: ctx.id,
      key: ctx.key,
      requestHash: sha([
        'post_delegations',
        v.department,
        v.manager,
        v.delegate,
        v.starts,
        v.ends,
        v.reason,
      ]),
      receipt: {
        id: ctx.id,
        version: 1,
        state: Date.parse(v.starts) <= this.now() ? 'active' : 'scheduled',
        correlation: ctx.correlation,
      },
      actor: actor.principal,
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw delegationRefusal(out.outcome)
  }
}
