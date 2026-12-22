import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { ESTIMATE_INPUT_REFUSALS, refusalOf } from '../../domain/errors/quotes.errors'
import type { EstimateInput } from '../../domain/rules/estimate-input.rules'
import type { EstimateInputPort, QuoteReach } from '../ports/estimate-input.port'

/** Technical and Procurement hand approved scope and indicative costs on to Finance. */
export class EstimateInputService {
  constructor(
    private readonly store: EstimateInputPort,
    private readonly auth: Authorizer,
  ) {}
  async send(
    actor: Actor,
    job: string,
    version: number,
    v: EstimateInput,
    ctx: { key: string; correlation: string },
  ) {
    if (actor.kind === 'customer') throw new RoleDenied()
    const scopes: Scope[] = await this.auth.scopes(actor.principal, 'post_jobs_id_estimate_inputs')
    const reach: QuoteReach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!reach.all && !reach.department && !reach.assigned) throw new RoleDenied()
    const out = await this.store.send({
      job,
      version,
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['estimate_inputs', actor.principal, job, String(version), JSON.stringify(v)].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay')
      return (out as { receipt: { version: number } }).receipt
    throw refusalOf(ESTIMATE_INPUT_REFUSALS, out.outcome)
  }
}
