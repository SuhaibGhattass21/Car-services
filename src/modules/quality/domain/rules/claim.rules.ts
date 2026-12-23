import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export type ClaimRecord = {
  id: string
  version: number
  created_at: string
  updated_at: string
  support: string
  coverage?: string
  issue: string
  reviewer?: string
  eligibility?: string
  decision: string
  corrective_job?: string
  resolution?: string
}
export const CLAIM_FILTERS = ['support', 'coverage', 'reviewer', 'corrective_job']
export type ClaimFilters = Partial<
  Record<'support' | 'coverage' | 'reviewer' | 'corrective_job', string>
>
export function claimFiltersOf(q: Record<string, unknown>): ClaimFilters {
  const f: ClaimFilters = {}
  for (const k of CLAIM_FILTERS as (keyof ClaimFilters)[]) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  return f
}
export const claimListing = (f: ClaimFilters) =>
  'claims:' + JSON.stringify([f.support, f.coverage, f.reviewer, f.corrective_job])

const obj = (body: unknown, allowed: string[]) => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !allowed.includes(k))) throw new InvalidInput()
  return b
}
const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
const text = (v: unknown, max = 2000) => {
  if (typeof v !== 'string' || v.trim().length < 1 || v.trim().length > max) throw new InvalidInput()
  return v.trim()
}

export type NewClaim = { support: string; coverage?: string; issue: string }
export function newClaimOf(body: unknown): NewClaim {
  const b = obj(body, ['support', 'coverage', 'issue'])
  const v: NewClaim = { support: id(b.support), issue: text(b.issue) }
  if (b.coverage !== undefined) v.coverage = id(b.coverage)
  return v
}
export type ClaimReview = { eligibility: string }
export function claimReviewOf(body: unknown): ClaimReview {
  return { eligibility: text(obj(body, ['eligibility']).eligibility) }
}
export type ClaimDecision = {
  decision: 'accept' | 'reject'
  eligibility: string
  resolution: string
  corrective_job?: string
}
export function claimDecisionOf(body: unknown): ClaimDecision {
  const b = obj(body, ['decision', 'eligibility', 'resolution', 'corrective_job'])
  if (b.decision !== 'accept' && b.decision !== 'reject') throw new InvalidInput()
  const v: ClaimDecision = {
    decision: b.decision,
    eligibility: text(b.eligibility),
    resolution: text(b.resolution),
  }
  if (b.corrective_job !== undefined) {
    // Corrective work follows only an accepted claim, and is never opened by the decision itself.
    if (v.decision !== 'accept') throw new InvalidInput()
    v.corrective_job = id(b.corrective_job)
  }
  return v
}
