/** The provider cannot be reached or asked to wait; trying again later may work. */
export class PushUnavailable extends Error {}
/** The provider will never accept this destination, for example a token it no longer knows. */
export class PushRejected extends Error {}

/**
 * Delivers one push message. A real provider is an adapter added when it is approved and configured.
 * The key makes a send safe to repeat: the provider remembers what it accepted under it.
 */
export interface PushSender {
  /** Whether a provider is active. Without one, push messages are not created or attempted. */
  readonly enabled: boolean
  send(i: {
    key: string
    platform: string
    token: string
    code: string
    message_ar: string
    message_en: string
  }): Promise<{ reference: string }>
  /** What the provider holds for this key, or null when it never accepted one. */
  reconcile(key: string): Promise<{ reference: string } | null>
}
