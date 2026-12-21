import { DomainError } from '../../../../shared/errors'

/** Injection token for the invitation sender. */
export const INVITATION_SENDER = Symbol('INVITATION_SENDER')
/** Delivers an activation invitation to an email address. A real provider is added when one is approved. */
export interface InvitationSender {
  send(email: string, token: string): Promise<void>
}
export const invitationsOff = () =>
  new DomainError('unavailable', 'DELIVERY_UNAVAILABLE', 'Invitation delivery is not available')
