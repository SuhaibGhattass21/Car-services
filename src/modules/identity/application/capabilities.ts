import { sameDigest, tokenTag } from '../domain/credentials'
/**
 * A request-only capability for a guest. Issued when an emergency contact is verified (post_emergency_id_contact).
 * Tokens are signed and expire, so a guest path accepts nothing that was not issued here.
 */
export interface Capabilities {
  resolve(token: string): Promise<{ request: string } | null>
}
/** Proposed. How long a verified guest keeps their request-only capability. Not approved policy. */
export const CAPABILITY_MINUTES = 120
/** Injection token for the capability issuer. */
export const CAPABILITY_ISSUER = Symbol('CAPABILITY_ISSUER')
export interface CapabilityIssuer {
  issue(request: string): { capability: string; expires_at: string }
}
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
/** Injection token for the capabilities service. */
export const CAPABILITIES = Symbol('CAPABILITIES')
