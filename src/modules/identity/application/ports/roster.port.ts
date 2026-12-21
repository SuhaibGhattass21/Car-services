import { type Page } from '../../../../shared/paging'
import { type Shift, type Window } from '../../domain/rules/roster.rules'

export interface Roster {
  /** The caller's own shifts overlapping the window, by start time. `mark` is the start for paging. */
  own(p: Page & { limit: number }, w: Window, self: string): Promise<(Shift & { mark: string })[]>
}
