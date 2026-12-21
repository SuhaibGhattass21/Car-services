import type { Actor } from '../../../../shared/actor'
import { DomainError, RoleDenied } from '../../../../shared/errors'
import type { Capabilities } from '../../../identity/application/ports/capability.port'
import { RequestNotFound } from '../../domain/errors/jobs.errors'
import type { RequestStatusPort, StatusParty } from '../ports/request-status.port'

/** Where a request stands. A customer sees their own; a guest sees only the request their capability names. */
export class RequestStatusService {
  constructor(
    private readonly store: RequestStatusPort,
    private readonly capabilities: Capabilities,
  ) {}
  async read(actor: Actor | undefined, capability: string | undefined, request: string) {
    let who: StatusParty
    if (actor) {
      if (actor.kind !== 'customer') throw new RoleDenied()
      who = { principal: actor.principal }
    } else {
      const held = capability ? await this.capabilities.resolve(capability.slice(0, 500)) : null
      // A capability for another request is no capability for this one.
      if (!held || held.request !== request)
        throw new DomainError(
          'unauthenticated',
          'CAPABILITY_REQUIRED',
          'Sign in or use your request capability',
        )
      who = { guest: held.request }
    }
    const s = await this.store.status(request, who)
    if (!s) throw new RequestNotFound()
    return s
  }
}
