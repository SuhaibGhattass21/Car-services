import { invitationsOff, type InvitationSender } from '../../application/ports/invitation-sender.port'

/** Fails closed until an invitation provider is approved and configured. */
export class UnavailableInvitations implements InvitationSender {
  async send(): Promise<never> {
    throw invitationsOff()
  }
}
