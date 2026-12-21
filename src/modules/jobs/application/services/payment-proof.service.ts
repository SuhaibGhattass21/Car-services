import { createHash } from 'node:crypto'
import type { Capabilities } from '../../../identity/application/ports/capability.port'
import { DomainError } from '../../../../shared/errors'
import { paymentProofRefusal } from '../../domain/errors/jobs.errors'
import type { PaymentProof } from '../../domain/rules/payment-proof.rules'
import type { PaymentProofPort } from '../ports/payment-proof.port'

/** A verified guest sends proof of the deposit for their request. Finance reviews it next. */
export class PaymentProofService {
  constructor(
    private readonly store: PaymentProofPort,
    private readonly capabilities: Capabilities,
  ) {}
  async submit(
    request: string,
    capability: string | undefined,
    version: number,
    v: PaymentProof,
    ctx: { key: string; correlation: string },
  ) {
    const held = capability ? await this.capabilities.resolve(capability.slice(0, 500)) : null
    // A capability for another request is no capability for this one.
    if (!held || held.request !== request)
      throw new DomainError(
        'unauthenticated',
        'CAPABILITY_REQUIRED',
        'A valid request capability is required',
      )
    const out = await this.store.submit({
      request,
      version,
      value: v,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(
          ['post_requests_id_payment_proof', request, String(version), JSON.stringify(v)].join('\n'),
        )
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw paymentProofRefusal(out.outcome)
  }
}
