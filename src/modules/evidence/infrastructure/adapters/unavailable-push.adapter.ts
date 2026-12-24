import { PushUnavailable, type PushSender } from '../../application/ports/push-sender.port'

/** No push provider is approved and configured yet, so nothing is created for it and nothing is sent. */
export class UnavailablePush implements PushSender {
  readonly enabled = false
  async send(): Promise<never> {
    throw new PushUnavailable()
  }
  async reconcile(): Promise<never> {
    throw new PushUnavailable()
  }
}
