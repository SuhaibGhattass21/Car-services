import { DomainError } from '../../../../shared/errors'
import { randomUUID } from 'node:crypto'
import {
  codeDigest,
  hashPassword,
  newCode,
  newToken,
  tokenHash,
} from '../../domain/rules/credentials.rules'

import { deliver, type CodeSender } from '../ports/code-sender.port'
import type { ActivationPort } from '../ports/activation.port'
/** Consumes one activation invitation, sets the first password, sends a phone code and returns an enrollment-only credential. No session is issued. */
export class ActivateStaff {
  constructor(
    private readonly store: ActivationPort,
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
      throw new DomainError(
        'unauthenticated',
        'INVALID_INVITATION',
        'The invitation is invalid or expired',
      )
    if (out === 'replay')
      throw new DomainError(
        'conflict',
        'IDEMPOTENCY_CONFLICT',
        'This request key was already used. Use a new key',
      )
    return { enrollment }
  }
}
