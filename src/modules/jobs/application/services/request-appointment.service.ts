import { RequestNotFound } from '../../domain/errors/jobs.errors'
import type { Actor } from '../../../../shared/actor'
import { DomainError, RoleDenied } from '../../../../shared/errors'
import { RequestAppointmentPort } from '../ports/request-appointment.port'
/** The preferred and confirmed visit time of the customer's own request. */
export class RequestAppointmentService {
  constructor(private readonly store: RequestAppointmentPort) {}
  async read(actor: Actor, request: string) {
    if (actor.kind !== 'customer') throw new RoleDenied()
    const a = await this.store.current(request, actor.principal)
    if (a === 'no_request') throw new RequestNotFound()
    if (a === 'none')
      throw new DomainError('not_found', 'NO_APPOINTMENT', 'This request has no appointment')
    return a
  }
}
