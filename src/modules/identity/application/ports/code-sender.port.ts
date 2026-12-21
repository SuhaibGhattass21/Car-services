import { DomainError } from '../../../../shared/errors'

/** Injection token for the SMS code sender. */
export const CODE_SENDER = Symbol('CODE_SENDER')
/** Delivers a one-time code to a phone. Real providers are adapters added when activated. */
export interface CodeSender {
  send(phone: string, code: string): Promise<void>
}
const off = () =>
  new DomainError('unavailable', 'DELIVERY_UNAVAILABLE', 'Code delivery is not available')
/** A provider failure is a 503 for the caller. The provider's own error never leaves the server. */
export async function deliver(send: () => Promise<void>): Promise<void> {
  try {
    await send()
  } catch (e) {
    if (e instanceof DomainError) throw e
    throw off()
  }
}
export const deliveryOff = off
