import type { Actor } from './actor'
import { Denied } from './errors'

export type Scope = 'own' | 'assigned' | 'department' | 'related' | 'organization'
/** Injection token for the Authorizer. Provided once by PlatformModule. */
export const AUTHORIZER = Symbol('AUTHORIZER')
export interface Authorizer {
  /** Scopes granted for an operation by the actor's current roles. Empty when nothing is granted. */
  scopes(principal: string, operation: string): Promise<Scope[]>
}
/** Explicit grant check. Roles alone grant nothing: an active grant rule for the operation must exist. */
export async function requireScope(
  auth: Authorizer,
  actor: Actor,
  operation: string,
  needed: Scope,
): Promise<void> {
  if (actor.kind === 'customer' || !(await auth.scopes(actor.principal, operation)).includes(needed))
    throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
}
