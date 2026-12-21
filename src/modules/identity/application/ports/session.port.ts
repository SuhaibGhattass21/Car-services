import type { Actor } from '../../../../shared/actor'
export interface SessionPort {
  /** Resolves a live session by token digest. Revoked, expired, suspended or ended accounts return null. */
  find(digest: string): Promise<Omit<Actor, 'via'> | null>
}
