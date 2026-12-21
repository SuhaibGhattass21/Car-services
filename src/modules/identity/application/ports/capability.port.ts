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
/** Injection token for the capabilities service. */
export const CAPABILITIES = Symbol('CAPABILITIES')
