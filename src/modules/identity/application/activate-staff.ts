import { randomUUID } from 'node:crypto'
import { codeDigest, hashPassword, newCode, newToken, tokenHash } from '../domain/credentials'
import { Denied } from '../../../shared/errors'

/** Delivers a one-time code to a phone. Real providers are adapters added when activated. */
/** Injection token for the SMS code sender. */
export const CODE_SENDER = Symbol('CODE_SENDER')
export interface CodeSender {
  send(phone: string, code: string): Promise<void>
}
export class UnavailableSender implements CodeSender {
  async send(): Promise<never> {
    throw new Denied(503, 'DELIVERY_UNAVAILABLE', 'Code delivery is not available')
  }
}

/** A provider failure is a 503 for the caller. The provider's own error never leaves the server. */
export async function deliver(send: () => Promise<void>): Promise<void> {
  try {
    await send()
  } catch (e) {
    if (e instanceof Denied) throw e
    throw new Denied(503, 'DELIVERY_UNAVAILABLE', 'Code delivery is not available')
  }
}

export type Activated = 'activated' | 'invalid' | 'replay'
export interface Activations {
  activate(i: {
    invitation: string
    passwordHash: string
    enrollment: string
    enrollmentExpires: Date
    challenge: { id: string; digest: string; expires: Date }
    deliver: (phone: string) => Promise<void>
    key: string
    correlation: string
  }): Promise<Activated>
}
/** Consumes one activation invitation, sets the first password, sends a phone code and returns an enrollment-only credential. No session is issued. */
export class ActivateStaff {
  constructor(
    private readonly store: Activations,
    private readonly sender: CodeSender,
    private readonly enrollmentMinutes = 15,
    private readonly now: () => number = Date.now,
  ) {}
  async execute(
    input: { invitation: string; password: string },
    ctx: { key: string; correlation: string },
  ) {
    const enrollment = newToken(),
      code = newCode(),
      id = randomUUID()
    const expires = new Date(this.now() + this.enrollmentMinutes * 60000)
    const out = await this.store.activate({
      invitation: tokenHash(input.invitation),
      passwordHash: await hashPassword(input.password),
      enrollment: tokenHash(enrollment),
      enrollmentExpires: expires,
      challenge: { id, digest: codeDigest(id, code), expires },
      deliver: (phone) => deliver(() => this.sender.send(phone, code)),
      key: ctx.key,
      correlation: ctx.correlation,
    })
    if (out === 'invalid')
      throw new Denied(401, 'INVALID_INVITATION', 'The invitation is invalid or expired')
    if (out === 'replay')
      throw new Denied(409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used. Use a new key')
    return { enrollment }
  }
}
