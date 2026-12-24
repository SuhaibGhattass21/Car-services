import type {
  DeliveryChannel,
  DeliveryRecord,
  MilestoneAudience,
} from '../../domain/rules/delivery.rules'

/** Messages to customers and their history. The history stays whatever becomes of the event or the service. */
export interface DeliveryPort {
  audience(milestone: string): Promise<MilestoneAudience | null>
  /**
   * Saves the message once under its key and returns it. An in-app message is delivered the moment it exists;
   * a push message waits as pending until the provider accepts it. Saving again changes nothing.
   */
  ensure(i: {
    customer: string
    request: string
    milestone: string
    channel: DeliveryChannel
    key: string
    template: string
  }): Promise<DeliveryRecord>
  markSent(id: string, references: string[]): Promise<void>
  markFailed(id: string, reason: string): Promise<void>
  /** A destination the provider refuses for good is ended, so nothing more is sent to it. */
  revokeDevice(id: string): Promise<void>
}
