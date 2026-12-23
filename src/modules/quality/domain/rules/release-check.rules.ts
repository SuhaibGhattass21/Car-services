/** Why a held vehicle cannot be handed back yet. Codes are stable and sorted in the answer. */
export const RELEASE_BLOCKERS = [
  'BALANCE_OPEN',
  'CUSTODY_NOT_HELD',
  'EXCEPTION_PENDING',
  'HOLD_OPEN',
  'QC_FAILED',
  'QC_MISSING',
  'WORK_OPEN',
] as const
export type ReleaseBlocker = (typeof RELEASE_BLOCKERS)[number]
export type ReleaseCheck = { allowed: boolean; blockers: ReleaseBlocker[]; jobs: string[] }
/** What the database says about a custody and the live jobs on it. */
export type ReleaseFacts = {
  custody: string
  jobs: {
    id: string
    work_open: boolean
    hold_open: boolean
    balance_open: boolean
    /** Per completed work order: its latest report and whether an accepted exception excuses it. */
    works: {
      report: string | null
      result: string | null
      critical: boolean
      excused: boolean
      pending: boolean
    }[]
  }[]
}
export function releaseCheckOf(facts: ReleaseFacts): ReleaseCheck {
  const found = new Set<ReleaseBlocker>()
  if (facts.custody !== 'held') found.add('CUSTODY_NOT_HELD')
  for (const j of facts.jobs) {
    if (j.work_open) found.add('WORK_OPEN')
    if (j.hold_open) found.add('HOLD_OPEN')
    if (j.balance_open) found.add('BALANCE_OPEN')
    for (const w of j.works) {
      if (w.pending) found.add('EXCEPTION_PENDING')
      if (w.report === null) found.add('QC_MISSING')
      else if (!((w.result === 'pass' || w.result === 'conditional') && !w.critical) && !w.excused)
        found.add('QC_FAILED')
    }
  }
  const blockers = [...found].sort()
  return { allowed: blockers.length === 0, blockers, jobs: facts.jobs.map((j) => j.id).sort() }
}
