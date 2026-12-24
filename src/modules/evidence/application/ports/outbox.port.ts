import type { DeliveryReason, OutboxEvent } from '../../domain/rules/delivery.rules'

export type OutboxBacklog = {
  due: number
  waiting: number
  exhausted: number
  oldest_due_seconds: number
}
/** The worker's view of the outbox. Every step is durable, so a crash loses and repeats nothing. */
export interface OutboxPort {
  /**
   * Takes the next due event for this worker alone. The try is counted at once and the event is leased,
   * so a worker that dies mid-way has still used a try and the event comes back after the lease.
   */
  claimDue(): Promise<OutboxEvent | null>
  complete(id: string): Promise<void>
  /** Waits before the next try, longer each time, and records why. */
  retryLater(id: string, failed: number, reason: DeliveryReason): Promise<void>
  /** Gives the event up for a person to look at: it is no longer taken, and keeps its reason. */
  park(id: string, reason: DeliveryReason): Promise<void>
  /** How much is waiting: due now, waiting for a retry, parked for a person, and how long the oldest due one has waited. */
  backlog(): Promise<OutboxBacklog>
  /** Events that ran out of tries or were parked, for controlled replay. */
  exhausted(): Promise<
    { id: string; topic: string; aggregate: string; attempts: number; error: string | null }[]
  >
  /** Puts one exhausted event back with fresh tries, and its failed messages back to pending. */
  replay(id: string): Promise<boolean>
}
