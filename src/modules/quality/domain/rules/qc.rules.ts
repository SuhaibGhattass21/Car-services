import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export type QcItem = {
  criterion: string
  result: 'pass' | 'fail' | 'na'
  note?: string
  corrective?: string
}
export type NewQc = {
  form: string
  method: 'remote' | 'physical'
  findings: string
  items: QcItem[]
  evidence?: string[]
}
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
const text = (v: unknown, max = 4000) => {
  if (typeof v !== 'string' || v.trim().length < 1 || v.trim().length > max) throw new InvalidInput()
  return v.trim()
}
/** A checklist line: a failed one must say how to put it right. */
function itemOf(raw: unknown): QcItem {
  const b = obj(raw, ['criterion', 'result', 'note', 'corrective'])
  if (!['pass', 'fail', 'na'].includes(b.result as string)) throw new InvalidInput()
  const v: QcItem = { criterion: id(b.criterion), result: b.result as QcItem['result'] }
  if (b.note !== undefined) v.note = text(b.note, 1000)
  if (b.corrective !== undefined) v.corrective = text(b.corrective, 1000)
  if (v.result === 'fail' && v.corrective === undefined) throw new InvalidInput()
  return v
}
export function newQcOf(body: unknown): NewQc {
  const b = obj(body, ['form', 'method', 'findings', 'items', 'evidence'])
  if (!['remote', 'physical'].includes(b.method as string)) throw new InvalidInput()
  if (!Array.isArray(b.items) || b.items.length < 1 || b.items.length > 200) throw new InvalidInput()
  const items = b.items.map(itemOf)
  if (new Set(items.map((i) => i.criterion)).size !== items.length) throw new InvalidInput()
  const v: NewQc = {
    form: id(b.form),
    method: b.method as NewQc['method'],
    findings: text(b.findings),
    items,
  }
  if (b.evidence !== undefined) {
    if (!Array.isArray(b.evidence) || b.evidence.length > 20) throw new InvalidInput()
    v.evidence = b.evidence.map(id)
    if (new Set(v.evidence).size !== v.evidence.length) throw new InvalidInput()
  }
  return v
}
/** Any failed critical line fails the report; any other failed line releases it only with conditions. */
export function qcVerdict(lines: { result: string; critical: boolean }[]) {
  const critical = lines.some((l) => l.critical && l.result === 'fail')
  const result = critical ? 'fail' : lines.some((l) => l.result === 'fail') ? 'conditional' : 'pass'
  return { result, critical } as const
}
export type QcReport = {
  id: string
  version: number
  created_at: string
  updated_at: string
  work: string
  form: string
  method: string
  reviewer: string
  findings: string
  critical: boolean
  result: string
  decided?: string
  items: { criterion: string; result: string; critical: boolean; note?: string; corrective?: string }[]
}
export const qcListing = (work: string) => 'qc-result:' + work
