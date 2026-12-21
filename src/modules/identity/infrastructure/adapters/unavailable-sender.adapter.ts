import { deliveryOff, type CodeSender } from '../../application/ports/code-sender.port'

/** Fails closed until an SMS provider is approved and configured. */
export class UnavailableSender implements CodeSender {
  async send(): Promise<never> {
    throw deliveryOff()
  }
}
