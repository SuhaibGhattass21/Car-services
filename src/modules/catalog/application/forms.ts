import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import type { FormLink, NewForm } from '../domain/form'

/** What the caller may reach. A customer reaches only their own requests. */
export type FormReach = { customer: boolean; all: boolean; department: boolean; assigned: boolean }
export type FormOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome:
        | 'conflict'
        | 'stale'
        | 'not_found'
        | 'unknown_template'
        | 'restricted'
        | 'context_required'
        | 'context_mismatch'
        | 'template_mismatch'
        | 'future_capture'
        | 'invalid_answers'
        | 'already_linked'
    }
export interface Forms {
  create(i: {
    value: NewForm
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    reach: FormReach
    correlation: string
  }): Promise<FormOutcome>
  link(i: {
    id: string
    version: number
    value: FormLink
    key: string
    requestHash: string
    actor: string
    reach: FormReach
    correlation: string
  }): Promise<FormOutcome>
}
const REFUSALS: Record<string, [403 | 404 | 409 | 412 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  stale: [412, 'STALE_VERSION', 'The form changed since you read it'],
  not_found: [404, 'NOT_FOUND', 'Not found'],
  unknown_template: [422, 'UNKNOWN_TEMPLATE', 'The form template does not exist or is not published'],
  restricted: [403, 'FORM_RESTRICTED', 'You may not submit this form'],
  context_required: [
    422,
    'CONTEXT_REQUIRED',
    'This form must be tied to a request, work order or handover',
  ],
  context_mismatch: [
    422,
    'CONTEXT_MISMATCH',
    'The request, work order and handover do not belong together',
  ],
  template_mismatch: [422, 'TEMPLATE_MISMATCH', 'This template is not the one pinned for that service'],
  future_capture: [422, 'CAPTURED_IN_FUTURE', 'The capture time is in the future'],
  invalid_answers: [422, 'INVALID_ANSWERS', 'The answers do not fit the form'],
  already_linked: [409, 'ALREADY_LINKED', 'The form is already linked elsewhere'],
}
/** Submits pinned forms and ties them to the work they belong to. */
export class FormService {
  constructor(
    private readonly store: Forms,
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
    if (!r.all && !r.department && !r.assigned)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    return r
  }
  private done(out: FormOutcome) {
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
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
