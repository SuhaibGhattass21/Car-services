import type { Receipt } from '../../../../shared/receipt'
import type { Profile, ProfilePatch } from '../../domain/rules/profile.rules'

export type ProfileOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | { outcome: 'conflict' | 'not_found' | 'stale' | 'no_change' }
export interface ProfilePort {
  find(principal: string): Promise<Profile | null>
  patch(i: {
    value: ProfilePatch
    version?: number
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<ProfileOutcome>
}
