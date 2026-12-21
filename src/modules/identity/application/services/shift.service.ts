import { ShiftNotFound } from '../../domain/errors/identity.errors'
import { shiftRefusal } from '../../domain/errors/identity.errors'
import { createHash } from 'node:crypto'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { shiftListing, type NewShift, type ShiftFilters } from '../../domain/rules/shift.rules'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { DomainError, RoleDenied } from '../../../../shared/errors'
import { Reach, ShiftOutcome, Shifts } from '../ports/shift.port'
const sha = (parts: unknown[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
const finish = (o: ShiftOutcome) => {
  if (o.outcome === 'done' || o.outcome === 'replay') return o.receipt
  throw shiftRefusal(o.outcome)
}

/** Working shifts. Managers and HR schedule them, employees check in to their own. */
export class ShiftService {
  constructor(
    private readonly store: Shifts,
    private readonly auth: Authorizer,
    private readonly now: () => number = Date.now,
    private readonly earlyMinutes = 30,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<Reach> {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      reports: scopes.includes('related') || scopes.includes('assigned'),
      own: scopes.includes('own'),
    }
    if (!r.all && !r.department && !r.reports && !r.own) throw new RoleDenied()
    return r
  }
  /** Scheduling is for managers and HR. Having only an own-scope grant does not allow it. */
  private async scheduler(actor: Actor, operation: string): Promise<Reach> {
    const r = await this.reach(actor, operation)
    if (!r.all && !r.department && !r.reports) throw new RoleDenied()
    return { ...r, own: false }
  }
  async list(actor: Actor, page: Page, filters: ShiftFilters) {
    const r = await this.reach(actor, 'get_shifts')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...s }) => s),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(shiftListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_shifts_id')
    const s = await this.store.find(id, actor.principal, r)
    if (!s) throw new ShiftNotFound()
    return s
  }
  async create(actor: Actor, v: NewShift, ctx: { key: string; id: string; correlation: string }) {
    const reach = await this.scheduler(actor, 'post_shifts')
    // A shift that has already ended could never be worked.
    if (Date.parse(v.ends) <= this.now())
      throw new DomainError('invalid', 'PERIOD_ENDED', 'The shift has already ended')
    return finish(
      await this.store.create({
        value: v,
        id: ctx.id,
        key: ctx.key,
        requestHash: sha(['post_shifts', v.staff, v.starts, v.ends]),
        receipt: { id: ctx.id, version: 1, state: 'planned', correlation: ctx.correlation },
        reach,
        actor: actor.principal,
        correlation: ctx.correlation,
      }),
    )
  }
  private write(
    actor: Actor,
    id: string,
    version: number,
    ctx: { key: string; correlation: string },
    op: string,
    parts: unknown[],
  ) {
    return {
      id,
      version,
      key: ctx.key,
      requestHash: sha([op, id, version, ...parts]),
      actor: actor.principal,
      correlation: ctx.correlation,
    }
  }
  async cancel(
    actor: Actor,
    id: string,
    version: number,
    v: { reason: string },
    ctx: { key: string; correlation: string },
  ) {
    const reach = await this.scheduler(actor, 'post_shifts_id_cancel')
    return finish(
      await this.store.cancel({
        ...this.write(actor, id, version, ctx, 'post_shifts_id_cancel', [v.reason]),
        reason: v.reason,
        reach,
      }),
    )
  }
  async checkIn(
    actor: Actor,
    id: string,
    version: number,
    ctx: { key: string; correlation: string; attendance: string },
  ) {
    const r = await this.reach(actor, 'post_shifts_id_check_in')
    if (!r.own) throw new RoleDenied()
    return finish(
      await this.store.checkIn({
        ...this.write(actor, id, version, ctx, 'post_shifts_id_check_in', []),
        attendance: ctx.attendance,
        early: this.earlyMinutes,
      }),
    )
  }
}
