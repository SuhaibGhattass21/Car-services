import type { Actor } from '../../../../shared/actor'

export type Me = { actor_id: string; roles: string[]; permissions: string[]; expires_at: string }
export interface SessionProfilePort {
  /** Current roles, the operations they grant, and the session expiry. Null if the session is gone. */
  read(actor: Pick<Actor, 'session' | 'principal'>): Promise<Me | null>
}
