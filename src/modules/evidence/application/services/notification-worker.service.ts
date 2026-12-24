import {
  MAX_ATTEMPTS,
  MILESTONE_TOPIC,
  deliveryKey,
  deviceKey,
  templateOf,
  type DeliveryReason,
  type OutboxEvent,
} from '../../domain/rules/delivery.rules'
import { openToken } from '../../domain/rules/device.rules'
import type { DeliveryPort } from '../ports/delivery.port'
import type { OutboxPort } from '../ports/outbox.port'
import { PushRejected, PushUnavailable, type PushSender } from '../ports/push-sender.port'

/** What one pass of the worker did. */
export type NotificationRun = { delivered: number; retried: number; parked: number }
/** Events a pass takes at most, so one pass cannot run for long. */
const PER_PASS = 50

/**
 * Turns announced events into messages for customers. It tells nobody anything on its own: only an event
 * that Operations published (a milestone) ever reaches a customer, never a late task or an internal change.
 *
 * Every step is safe to repeat. A message exists once under its key. A provider is asked what became of a
 * key before it is asked to send it again, so a crash after the provider accepted a message and before we
 * wrote that down does not send it twice.
 */
export class NotificationWorkerService {
  constructor(
    private readonly outbox: OutboxPort,
    private readonly delivery: DeliveryPort,
    private readonly push: PushSender,
  ) {}
  /** Delivers the event, or says why it should be tried again later or given up. */
  private async deliver(e: OutboxEvent): Promise<DeliveryReason | 'retry' | null> {
    if (e.topic !== MILESTONE_TOPIC) return 'unknown_topic'
    const a = await this.delivery.audience(e.aggregate)
    if (!a) return 'milestone_missing'
    // Nobody with an account owns this job, so there is no one to notify in the app.
    if (!a.customer) return null
    const base = {
      customer: a.customer,
      request: a.request,
      milestone: a.milestone,
      template: templateOf(a.code),
    }
    await this.delivery.ensure({
      ...base,
      channel: 'in_app',
      key: deliveryKey(a.milestone, a.customer, 'in_app'),
    })
    if (!this.push.enabled || a.devices.length === 0) return null
    const key = deliveryKey(a.milestone, a.customer, 'push')
    const note = await this.delivery.ensure({ ...base, channel: 'push', key })
    // A message already sent, or already failed for good, is not sent again by a repeated event.
    if (note.state !== 'pending') return null
    const accepted: string[] = []
    let waiting = false
    for (const d of a.devices) {
      const own = deviceKey(key, d.id)
      try {
        // The provider may already hold this message, from a try that died after it accepted, or from before
        // a replay: it is asked first, always, and only a message it does not hold is sent.
        const held = await this.push.reconcile(own)
        const sent =
          held ??
          (await this.push.send({
            key: own,
            platform: d.platform,
            token: openToken(d.cipher),
            code: a.code,
            message_ar: a.message_ar,
            message_en: a.message_en,
          }))
        accepted.push(sent.reference)
      } catch (err) {
        if (err instanceof PushRejected) await this.delivery.revokeDevice(d.id)
        else if (err instanceof PushUnavailable) waiting = true
        else throw err
      }
    }
    if (waiting) return 'retry'
    if (accepted.length) await this.delivery.markSent(note.id, accepted)
    else await this.delivery.markFailed(note.id, 'no_valid_device')
    return null
  }
  private async handle(e: OutboxEvent): Promise<'delivered' | 'retried' | 'parked'> {
    let outcome: DeliveryReason | 'retry' | null
    try {
      outcome = await this.deliver(e)
    } catch {
      outcome = 'error'
    }
    if (outcome === null) {
      await this.outbox.complete(e.id)
      return 'delivered'
    }
    if (outcome === 'unknown_topic' || outcome === 'milestone_missing') {
      await this.outbox.park(e.id, outcome)
      return 'parked'
    }
    // A provider that cannot be reached, or an unexpected fault, is waited for with growing pauses, up to a bound.
    const reason: DeliveryReason = outcome === 'retry' ? 'push_unavailable' : 'error'
    if (e.attempts >= MAX_ATTEMPTS) {
      await this.outbox.park(e.id, reason)
      return 'parked'
    }
    await this.outbox.retryLater(e.id, e.attempts, reason)
    return 'retried'
  }
  async runOnce(): Promise<NotificationRun> {
    const run: NotificationRun = { delivered: 0, retried: 0, parked: 0 }
    for (let i = 0; i < PER_PASS; i++) {
      const event = await this.outbox.claimDue()
      if (!event) break
      run[await this.handle(event)]++
    }
    return run
  }
  /** What is waiting: a rising count of due events, or an old oldest one, means the worker is not keeping up. */
  backlog() {
    return this.outbox.backlog()
  }
  /** Events a person must look at: they ran out of tries or were given up. */
  exhausted() {
    return this.outbox.exhausted()
  }
  /** Controlled replay of one exhausted event. */
  replay(id: string) {
    return this.outbox.replay(id)
  }
}
