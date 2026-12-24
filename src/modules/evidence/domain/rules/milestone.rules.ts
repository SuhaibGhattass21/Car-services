import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'

/** The progress points Operations may publish to the customer (BR-OPS-07). Internal transitions never notify. */
export const MILESTONE_CODES = [
  'request_confirmed',
  'technical_verification',
  'dispatched',
  'arrived',
  'workshop_intake',
  'in_repair',
  'qc_passed',
  'ready_for_return',
  'completed',
]
export type NewMilestone = {
  code: string
  message_ar: string
  message_en: string
  eta?: string
  evidence: string[]
}
const text = (v: unknown) => {
  if (typeof v !== 'string' || v.trim().length < 1 || v.trim().length > 1000) throw new InvalidInput()
  return v.trim()
}
export function newMilestoneOf(body: unknown): NewMilestone {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['code', 'message_ar', 'message_en', 'eta', 'evidence'].includes(k)))
    throw new InvalidInput()
  if (typeof b.code !== 'string' || !MILESTONE_CODES.includes(b.code)) throw new InvalidInput()
  const v: NewMilestone = {
    code: b.code,
    message_ar: text(b.message_ar),
    message_en: text(b.message_en),
    evidence: [],
  }
  if (b.eta !== undefined) {
    if (typeof b.eta !== 'string' || !isInstant(b.eta)) throw new InvalidInput()
    v.eta = new Date(b.eta).toISOString()
  }
  if (b.evidence !== undefined) {
    if (!Array.isArray(b.evidence) || b.evidence.length > 10) throw new InvalidInput()
    v.evidence = b.evidence.map((x) => {
      if (typeof x !== 'string' || !isUuid(x)) throw new InvalidInput()
      return x.toLowerCase()
    })
    if (new Set(v.evidence).size !== v.evidence.length) throw new InvalidInput()
  }
  return v
}
