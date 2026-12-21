import type { Actor } from '../../../../shared/actor'

export type Verified =
  | { status: 'issued'; created: boolean; bound: number }
  | { status: 'invalid' | 'replay' | 'name_required' | 'taken' }
export interface CustomerVerificationPort {
  verify(i: {
    challenge: string
    fullName?: string
    key: string
    requestHash: string
    matches: (challenge: string, stored: string) => boolean
    session: { hash: string; device: string; expires: Date }
    /** The session presented with this request, revoked only if it belongs to the verified customer. */
    current?: Pick<Actor, 'session' | 'principal'>
    correlation: string
  }): Promise<Verified>
}
