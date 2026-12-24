/** The outbox topic a published milestone is announced under. */
export const MILESTONE_TOPIC = 'milestone.published'
/** Times an event is tried before it is parked for a person to look at. The first try counts. */
export const MAX_ATTEMPTS = 6
/** How long a worker may hold an event before another may take it, as after a crash. */
export const LEASE_MINUTES = 10
const BACKOFF_FIRST_SECONDS = 30
const BACKOFF_CAP_SECONDS = 3600

/** Wait before the next try after the given number of failed tries: 30s, 1m, 2m, ... capped at an hour. */
export const backoffSeconds = (failed: number) =>
  Math.min(BACKOFF_FIRST_SECONDS * 2 ** Math.max(failed - 1, 0), BACKOFF_CAP_SECONDS)

export type DeliveryChannel = 'in_app' | 'push'
/** The key that makes one message to one customer on one channel happen once. */
export const deliveryKey = (milestone: string, customer: string, channel: DeliveryChannel) =>
  `milestone:${milestone}:${customer}:${channel}`
/** Each device is addressed under its own key, so a retry can ask the provider what became of it. */
export const deviceKey = (key: string, device: string) => `${key}:${device}`
export const templateOf = (code: string) => `milestone_${code}`

/** The customer-safe update an event announces, and who should hear of it. */
export type MilestoneAudience = {
  milestone: string
  request: string
  code: string
  message_ar: string
  message_en: string
  /** The registered customer who owns the job; null when nobody with an account does. */
  customer: string | null
  /** Active, unrevoked push destinations of that customer. */
  devices: { id: string; platform: string; cipher: string }[]
}
export type OutboxEvent = {
  id: string
  topic: string
  aggregate: string
  /** Tries made so far, this one included. */
  attempts: number
}
/** A saved message in the customer's delivery history. */
export type DeliveryRecord = { id: string; state: string }
/** Why an event is not delivered. A fixed code only: provider text and payloads never reach the record. */
export type DeliveryReason =
  'unknown_topic' | 'milestone_missing' | 'push_unavailable' | 'no_valid_device' | 'error'
