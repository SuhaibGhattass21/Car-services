import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

export type FormValue =
  | { code: string }
  | { lat: number; lon: number; address?: string }
  | { asset_ids: string[] }
  | { value: string | number | boolean }
export type FormAnswer = {
  question: string
  status: 'answered' | 'unknown' | 'na'
  value?: FormValue
  note?: string
}
export type NewForm = {
  template: string
  request?: string
  work?: string
  handover?: string
  answers: FormAnswer[]
  captured: string
}
export type FormLink = { item?: string; handover?: string; work?: string }

const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
const record = (v: unknown, keys: string[]) => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new InvalidInput()
  const r = v as Record<string, unknown>
  if (Object.keys(r).some((k) => !keys.includes(k))) throw new InvalidInput()
  return r
}
const num = (v: unknown, lo: number, hi: number) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw new InvalidInput()
  return v
}
/** One of the four shapes of a form value. */
export function valueOf(v: unknown): FormValue {
  const r = record(v, ['code', 'lat', 'lon', 'address', 'asset_ids', 'value'])
  if ('code' in r) {
    record(r, ['code'])
    if (typeof r.code !== 'string' || r.code.length < 1) throw new InvalidInput()
    return { code: r.code }
  }
  if ('lat' in r || 'lon' in r) {
    record(r, ['lat', 'lon', 'address'])
    const out: FormValue = { lat: num(r.lat, -90, 90), lon: num(r.lon, -180, 180) }
    if (r.address !== undefined) {
      if (typeof r.address !== 'string' || r.address.length < 1) throw new InvalidInput()
      out.address = r.address
    }
    return out
  }
  if ('asset_ids' in r) {
    record(r, ['asset_ids'])
    if (!Array.isArray(r.asset_ids)) throw new InvalidInput()
    const ids = r.asset_ids.map(id)
    if (new Set(ids).size !== ids.length) throw new InvalidInput()
    return { asset_ids: ids }
  }
  record(r, ['value'])
  if (!['string', 'number', 'boolean'].includes(typeof r.value)) throw new InvalidInput()
  if (typeof r.value === 'number' && !Number.isFinite(r.value)) throw new InvalidInput()
  return { value: r.value as string | number | boolean }
}
export function formOf(body: unknown): NewForm {
  const b = record(body, ['template', 'request', 'work', 'handover', 'answers', 'captured'])
  if (!Array.isArray(b.answers) || b.answers.length < 1 || b.answers.length > 500)
    throw new InvalidInput()
  const seen = new Set<string>()
  const answers = b.answers.map((x): FormAnswer => {
    const a = record(x, ['question', 'status', 'value', 'note'])
    const question = id(a.question)
    if (seen.has(question)) throw new InvalidInput()
    seen.add(question)
    if (a.status !== 'answered' && a.status !== 'unknown' && a.status !== 'na') throw new InvalidInput()
    const out: FormAnswer = { question, status: a.status }
    if (a.status === 'answered') {
      if (a.value === undefined) throw new InvalidInput()
      out.value = valueOf(a.value)
    } else if (a.value !== undefined) throw new InvalidInput()
    if (a.note !== undefined) {
      if (typeof a.note !== 'string' || a.note.length < 1 || a.note.length > 2000)
        throw new InvalidInput()
      out.note = a.note
    }
    return out
  })
  if (
    typeof b.captured !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})$/.test(b.captured)
  )
    throw new InvalidInput()
  const t = Date.parse(b.captured)
  if (!Number.isFinite(t)) throw new InvalidInput()
  const v: NewForm = {
    template: id(b.template),
    answers,
    captured: new Date(t).toISOString(),
  }
  for (const k of ['request', 'work', 'handover'] as const) if (b[k] !== undefined) v[k] = id(b[k])
  return v
}
export function linkOf(body: unknown): FormLink {
  const b = record(body, ['item', 'handover', 'work'])
  const v: FormLink = {}
  for (const k of ['item', 'handover', 'work'] as const) if (b[k] !== undefined) v[k] = id(b[k])
  if (!v.item && !v.handover && !v.work) throw new InvalidInput()
  return v
}
/** Does a typed value suit the kind of question it answers? */
export function fits(kind: string, options: unknown, v: FormValue): boolean {
  switch (kind) {
    case 'choice':
      return (
        'code' in v &&
        (!Array.isArray(options) || (options as unknown[]).includes((v as { code: string }).code))
      )
    case 'location':
      return 'lat' in v
    case 'photo':
      return 'asset_ids' in v
    case 'text':
      return 'value' in v && typeof v.value === 'string'
    case 'number':
      return 'value' in v && typeof v.value === 'number'
    case 'boolean':
      return 'value' in v && typeof v.value === 'boolean'
    case 'date':
      return 'value' in v && typeof v.value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.value)
    default:
      return false
  }
}
