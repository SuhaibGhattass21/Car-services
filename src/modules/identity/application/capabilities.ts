/**
 * A request-only capability for a guest. Issued when an emergency contact is verified (post_emergency_id_contact).
 * That operation is not built yet, so the default verifier accepts nothing and guest-only paths fail closed.
 */
export interface Capabilities {
  resolve(token: string): Promise<{ request: string } | null>
}
export class NoCapabilities implements Capabilities {
  async resolve(): Promise<null> {
    return null
  }
}
