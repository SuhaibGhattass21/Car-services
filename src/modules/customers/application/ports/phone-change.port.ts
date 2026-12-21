import type { Receipt } from '../../../../shared/receipt'

export type PhoneOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | { outcome: 'conflict' | 'invalid' | 'same_phone' | 'taken' | 'no_customer' }
export interface PhoneChangePort {
  change(i: {
    principal: string
    newPhone: string
    oldChallenge: string
    newChallenge: string
    matchesOld: (id: string, stored: string) => boolean
    matchesNew: (id: string, stored: string) => boolean
    key: string
    requestHash: string
    correlation: string
  }): Promise<PhoneOutcome>
}
