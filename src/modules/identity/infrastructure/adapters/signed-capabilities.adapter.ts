import { sameDigest, tokenTag } from '../../domain/rules/credentials.rules'
import {
  CAPABILITY_MINUTES,
  type Capabilities,
  type CapabilityIssuer,
} from '../../application/ports/capability.port'

/**
 * A signed, self-contained capability: the request id and an expiry, tagged with the server key.
 * It cannot be forged or stretched, and it carries nothing else.
 */
export class SignedCapabilities implements Capabilities, CapabilityIssuer {
  constructor(private readonly now: () => number = Date.now) {}
  issue(request: string) {
    const expires = this.now() + CAPABILITY_MINUTES * 60_000
    const body = Buffer.from(JSON.stringify({ r: request, e: expires })).toString('base64url')
    return { capability: `v1.${body}.${tokenTag(body)}`, expires_at: new Date(expires).toISOString() }
  }
  async resolve(token: string): Promise<{ request: string } | null> {
    const [v, body, tag, extra] = token.split('.')
    if (v !== 'v1' || !body || !tag || extra !== undefined || token.length > 500) return null
    let ok = false
    try {
      ok = sameDigest(tag, tokenTag(body))
    } catch {
      return null
    }
    if (!ok) return null
    try {
      const { r, e } = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
      if (typeof r !== 'string' || typeof e !== 'number' || e <= this.now()) return null
      return { request: r }
    } catch {
      return null
    }
  }
}
export class NoCapabilities implements Capabilities {
  async resolve(): Promise<null> {
    return null
  }
}
