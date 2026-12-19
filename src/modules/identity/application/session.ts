export type Actor = {
  session: string
  principal: string
  kind: 'customer' | 'staff' | 'contractor'
  mfa: boolean
  via: 'cookie' | 'bearer'
}
export interface Sessions {
  /** Resolves a live session by token digest. Revoked, expired, suspended or ended accounts return null. */
  find(digest: string): Promise<Omit<Actor, 'via'> | null>
}
export class Unauthenticated extends Error {}
export const requireActor = (req: { actor?: Actor }): Actor => {
  if (!req.actor) throw new Unauthenticated()
  return req.actor
}
