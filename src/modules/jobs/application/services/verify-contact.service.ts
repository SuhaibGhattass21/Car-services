import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { verifyContactRefusal } from '../../domain/errors/jobs.errors'
import type { ContactVerification } from '../../domain/rules/request-contact.rules'
import type { VerifyContactPort } from '../ports/verify-contact.port'

/** Staff record that a request contact was verified, by phone code or by hand. */
export class VerifyContactService {
  constructor(
    private readonly store: VerifyContactPort,
    private readonly auth: Authorizer,
  ) {}
  async verify(
    actor: Actor,
    request: string,
    version: number,
    v: ContactVerification,
    ctx: { key: string; correlation: string },
  ) {
    if (actor.kind !== 'staff') throw new RoleDenied()
    const scopes: Scope[] = await this.auth.scopes(actor.principal, 'post_requests_id_verify_contact')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!reach.all && !reach.department && !reach.assigned) throw new RoleDenied()
    const out = await this.store.verify({
      request,
      version,
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(
          [
            'post_requests_id_verify_contact',
            actor.principal,
            request,
            String(version),
            JSON.stringify(v),
          ].join('\n'),
        )
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw verifyContactRefusal(out.outcome)
  }
}
