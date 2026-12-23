import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { CustodyNotFound } from '../../domain/errors/quality.errors'
import { releaseCheckOf } from '../../domain/rules/release-check.rules'
import type { ReleaseCheckPort } from '../ports/release-check.port'

/** A preview of whether a held vehicle may go back to its owner. The handover verification rechecks. */
export class ReleaseCheckService {
  constructor(
    private readonly store: ReleaseCheckPort,
    private readonly auth: Authorizer,
  ) {}
  async check(actor: Actor, id: string) {
    if (actor.kind === 'customer') throw new RoleDenied()
    const scopes: Scope[] = await this.auth.scopes(actor.principal, 'get_custodies_id_release_check')
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned) throw new RoleDenied()
    const facts = await this.store.facts(id, actor.principal, r)
    if (!facts) throw new CustodyNotFound()
    return releaseCheckOf(facts)
  }
}
