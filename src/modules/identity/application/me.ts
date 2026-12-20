import type { Actor } from '../../../shared/actor'

export type Me = { actor_id: string; roles: string[]; permissions: string[]; expires_at: string }
export interface Profiles {
  /** Current roles, the operations they grant, and the session expiry. Null if the session is gone. */
  read(actor: Pick<Actor, 'session' | 'principal'>): Promise<Me | null>
}
export class ReadMe {
  constructor(private readonly store: Profiles) {}
  async execute(actor: Actor): Promise<Me | null> {
    return this.store.read(actor)
  }
}
