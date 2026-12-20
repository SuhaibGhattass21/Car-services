import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'

export type RequestAppointment = {
  id: string
  requested: string
  confirmed?: string
  method: string
  location: string
  state: string
}
export interface RequestAppointments {
  /** 'no_request' when the request is not this principal's, 'none' when it has no live appointment. */
  current(request: string, principal: string): Promise<RequestAppointment | 'no_request' | 'none'>
}
/** The preferred and confirmed visit time of the customer's own request. */
export class RequestAppointmentService {
  constructor(private readonly store: RequestAppointments) {}
  async read(actor: Actor, request: string) {
    if (actor.kind !== 'customer') throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    const a = await this.store.current(request, actor.principal)
    if (a === 'no_request') throw new Denied(404, 'NOT_FOUND', 'Request not found')
    if (a === 'none') throw new Denied(404, 'NO_APPOINTMENT', 'This request has no appointment')
    return a
  }
}
