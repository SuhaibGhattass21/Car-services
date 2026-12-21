import { StaffRecordNotFound } from '../../domain/errors/identity.errors'
import { staffRefusal } from '../../domain/errors/identity.errors'
import { createHash } from 'node:crypto'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { staffListing, type NewStaff, type StaffFilters } from '../../domain/rules/staff.rules'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { Visible, StaffOutcome, StaffDirectory } from '../ports/staff.port'
const sha = (parts: unknown[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
const refuse = (o: StaffOutcome): never => {
  throw staffRefusal(o.outcome)
}

/** Personnel records. Reads follow the grant's scope; writes need organization scope. */
export class StaffService {
  constructor(
    private readonly store: StaffDirectory,
    private readonly auth: Authorizer,
  ) {}
  private async visible(actor: Actor, operation: string): Promise<Visible> {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    const v = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      own: scopes.includes('own'),
    }
    if (!v.all && !v.department && !v.own) throw new RoleDenied()
    return v
  }
  private async organization(actor: Actor, operation: string) {
    const v = await this.visible(actor, operation)
    if (!v.all) throw new RoleDenied()
  }
  async list(actor: Actor, page: Page, filters: StaffFilters) {
    const v = await this.visible(actor, 'get_staff')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, v)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...s }) => s),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(staffListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const v = await this.visible(actor, 'get_staff_id')
    // Out of scope looks the same as missing, so ids cannot be probed.
    const s = await this.store.find(id, actor.principal, v)
    if (!s) throw new StaffRecordNotFound()
    return s
  }
  async create(actor: Actor, value: NewStaff, ctx: { key: string; id: string; correlation: string }) {
    await this.organization(actor, 'post_staff')
    const out = await this.store.create({
      value,
      id: ctx.id,
      key: ctx.key,
      requestHash: sha([
        'post_staff',
        value.actor,
        value.employee_no,
        value.full_name,
        value.phone,
        value.contact ?? '',
        value.department,
        value.manager ?? '',
        value.job_title,
        value.employment,
        value.start_date,
        value.end_date ?? '',
        value.active,
      ]),
      receipt: {
        id: ctx.id,
        version: 1,
        state: value.active ? 'active' : 'inactive',
        correlation: ctx.correlation,
      },
      actor: actor.principal,
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    return refuse(out)
  }
  async suspend(
    actor: Actor,
    id: string,
    version: number,
    value: { reason: string },
    ctx: { key: string; correlation: string },
  ) {
    await this.organization(actor, 'post_staff_id_suspend')
    const out = await this.store.suspend({
      id,
      version,
      reason: value.reason,
      key: ctx.key,
      requestHash: sha(['post_staff_id_suspend', id, version, value.reason]),
      actor: actor.principal,
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    return refuse(out)
  }
}
