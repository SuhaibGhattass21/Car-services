import type { CallbackWindow } from '../../domain/rules/callback-window.rules'

export interface CallbackWindowPort {
  /** The owner's view of a job; `null` when the job is not theirs. */
  find(job: string, principal: string): Promise<CallbackWindow | null>
}
