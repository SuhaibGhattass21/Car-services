import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import {
  handoverRefusal,
  SIGN_HANDOVER_REFUSALS,
  SUBMIT_HANDOVER_REFUSALS,
  VERIFY_HANDOVER_REFUSALS,
} from '../../domain/errors/custody.errors'
import type { SignHandover, SubmitHandover, VerifyHandover } from '../../domain/rules/handover.rules'
import type { HandoverWho } from '../ports/handover-read.port'
import type { HandoverSignPort } from '../ports/handover-sign.port'
import type { HandoverSubmitPort } from '../ports/handover-submit.port'
import type { HandoverVerifyPort } from '../ports/handover-verify.port'

const hash = (...parts: unknown[]) =>
  createHash('sha256')
    .update(parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join('\n'))
    .digest('hex')
type Ctx = { key: string; correlation: string }

/** The three steps that move a packet: seal it, sign it, review it. */
export class HandoverActionsService {
  constructor(
    private readonly submitter: HandoverSubmitPort,
    private readonly signer: HandoverSignPort,
    private readonly verifier: HandoverVerifyPort,
    private readonly auth: Authorizer,
  ) {}
  private async staff(actor: Actor, operation: string) {
    if (actor.kind === 'customer') throw new RoleDenied()
    const scopes: Scope[] = await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned) throw new RoleDenied()
    return r
  }
  async submit(actor: Actor, id: string, version: number, v: SubmitHandover, ctx: Ctx) {
    const reach = await this.staff(actor, 'post_handovers_id_submit')
    const out = await this.submitter.submit({
      id,
      version,
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: hash('post_handovers_id_submit', actor.principal, id, String(version), v),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw handoverRefusal(SUBMIT_HANDOVER_REFUSALS, out.outcome)
  }
  async sign(actor: Actor, id: string, v: SignHandover, ctx: Ctx) {
    // A customer signs as themselves. Anyone else needs the grant, and reaches only their own work.
    const who: HandoverWho =
      actor.kind === 'customer'
        ? { all: false, department: false, assigned: false, customer: true }
        : { ...(await this.staff(actor, 'post_handovers_id_sign')), customer: false }
    const out = await this.signer.sign({
      id,
      value: v,
      principal: actor.principal,
      kind: actor.kind,
      who,
      key: ctx.key,
      requestHash: hash('post_handovers_id_sign', actor.principal, id, v),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw handoverRefusal(SIGN_HANDOVER_REFUSALS, out.outcome)
  }
  async verify(actor: Actor, id: string, version: number, v: VerifyHandover, ctx: Ctx) {
    const reach = await this.staff(actor, 'post_handovers_id_verify')
    const out = await this.verifier.verify({
      id,
      version,
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: hash('post_handovers_id_verify', actor.principal, id, String(version), v),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw handoverRefusal(VERIFY_HANDOVER_REFUSALS, out.outcome)
  }
}
