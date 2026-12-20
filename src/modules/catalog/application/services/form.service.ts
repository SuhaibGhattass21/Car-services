import { formRefusal } from '../../domain/errors/catalog.errors'
import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import type { FormLink, NewForm } from '../../domain/rules/form.rules'
import { FormReach, FormOutcome, FormPort } from '../ports/form.port'
/** Submits pinned forms and ties them to the work they belong to. */
export class FormService {
  constructor(
    private readonly store: FormPort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<FormReach> {
    if (actor.kind === 'customer')
      return { customer: true, all: false, department: false, assigned: false }
    const scopes: Scope[] = await this.auth.scopes(actor.principal, operation)
    const r = {
      customer: false,
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      // Whoever holds only own scope is treated as assigned: reach comes from tasks they own.
      assigned: scopes.some((s) => s === 'assigned' || s === 'related' || s === 'own'),
    }
    if (!r.all && !r.department && !r.assigned) throw new RoleDenied()
    return r
  }
  private done(out: FormOutcome) {
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw formRefusal(out.outcome)
  }
  async submit(actor: Actor, v: NewForm, ctx: { key: string; id: string; correlation: string }) {
    const reach = await this.reach(actor, 'post_forms')
    return this.done(
      await this.store.create({
        value: v,
        id: ctx.id,
        key: ctx.key,
        requestHash: createHash('sha256')
          .update(['post_forms', actor.principal, JSON.stringify(v)].join('\n'))
          .digest('hex'),
        receipt: { id: ctx.id, version: 1, state: 'submitted', correlation: ctx.correlation },
        actor: actor.principal,
        reach,
        correlation: ctx.correlation,
      }),
    )
  }
  async link(
    actor: Actor,
    id: string,
    version: number,
    v: FormLink,
    ctx: { key: string; correlation: string },
  ) {
    const reach = await this.reach(actor, 'post_forms_id_link')
    return this.done(
      await this.store.link({
        id,
        version,
        value: v,
        key: ctx.key,
        requestHash: createHash('sha256')
          .update(
            ['post_forms_id_link', actor.principal, id, String(version), JSON.stringify(v)].join('\n'),
          )
          .digest('hex'),
        actor: actor.principal,
        reach,
        correlation: ctx.correlation,
      }),
    )
  }
}
