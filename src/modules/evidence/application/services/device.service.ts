import { createHash } from 'node:crypto'
import type { Actor } from '../../../../shared/actor'
import { DomainError, RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { DEVICE_REFUSALS } from '../../domain/errors/evidence.errors'
import { DEVICE_LISTING, sealToken, type NewDevice } from '../../domain/rules/device.rules'
import type { DeviceOutcome, DevicePort } from '../ports/device.port'

const sha = (...parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
const receiptOf = (out: DeviceOutcome) => {
  if (out.outcome === 'done' || out.outcome === 'replay')
    return (out as unknown as { receipt: { version: number } }).receipt
  throw new DomainError(...DEVICE_REFUSALS[out.outcome])
}

/** Customers and employees keep their own push destinations; each is tied to the session that made it. */
export class DeviceService {
  constructor(private readonly store: DevicePort) {}
  private own(actor: Actor) {
    if (actor.kind !== 'customer' && actor.kind !== 'staff') throw new RoleDenied()
  }
  async list(actor: Actor, page: Page) {
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, actor.principal)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...d }) => d),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(DEVICE_LISTING, page, last.mark, last.id)
          : undefined,
    }
  }
  async register(actor: Actor, id: string, v: NewDevice, ctx: { key: string; correlation: string }) {
    this.own(actor)
    return receiptOf(
      await this.store.register({
        principal: actor.principal,
        key: ctx.key,
        // Only a digest of the token joins the request fingerprint.
        requestHash: sha(
          'post_devices_register',
          actor.principal,
          actor.session,
          v.platform,
          sha(v.push_token),
        ),
        correlation: ctx.correlation,
        id,
        session: actor.session,
        platform: v.platform,
        cipher: sealToken(v.push_token),
        token: v.push_token,
      }),
    )
  }
  async unregister(actor: Actor, id: string, ctx: { key: string; correlation: string }) {
    return receiptOf(
      await this.store.unregister({
        principal: actor.principal,
        key: ctx.key,
        requestHash: sha('post_devices_id_unregister', actor.principal, id),
        correlation: ctx.correlation,
        id,
      }),
    )
  }
}
