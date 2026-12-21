import { type Page } from '../../../../shared/paging'

export type OwnTraining = {
  id: string
  category: 'onboarding' | 'training' | 'certificate' | 'qualification'
  skill: string
  completed?: string
  expires?: string
  state: 'assigned' | 'completed' | 'verified' | 'expired'
}
export interface TrainingBook {
  /** The caller's own records, oldest change first. `mark` is the change time for paging. */
  own(p: Page & { limit: number }, self: string): Promise<(OwnTraining & { mark: string })[]>
}
