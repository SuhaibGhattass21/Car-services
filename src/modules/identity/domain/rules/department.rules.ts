import { InvalidInput } from '../../../../shared/errors'

export type NewDepartment = { code: string; name_ar: string; name_en: string; active: boolean }
export type Department = NewDepartment & {
  id: string
  version: number
  created_at: string
  updated_at: string
}
export function departmentOf(body: unknown): NewDepartment {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['code', 'name_ar', 'name_en', 'active'].includes(k)))
    throw new InvalidInput()
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  const code = text(b.code),
    name_ar = text(b.name_ar),
    name_en = text(b.name_en)
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(code)) throw new InvalidInput()
  if (name_ar.length < 1 || name_ar.length > 120 || name_en.length < 1 || name_en.length > 120)
    throw new InvalidInput()
  if (typeof b.active !== 'boolean') throw new InvalidInput()
  return { code, name_ar, name_en, active: b.active }
}
