import { Unauthenticated } from './errors'

export type Actor = {
  session: string
  principal: string
  kind: 'customer' | 'staff' | 'contractor'
  mfa: boolean
  via: 'cookie' | 'bearer'
}
export const requireActor = (req: { actor?: Actor }): Actor => {
  if (!req.actor) throw new Unauthenticated()
  return req.actor
}
