import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export type NewRole = { code: string; department?: string; label: string; active: boolean }
export type Role = NewRole & { id: string; version: number; created_at: string; updated_at: string }
export function roleOf(body: unknown): NewRole {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['code', 'department', 'label', 'active'].includes(k)))
    throw new InvalidInput()
  const code = typeof b.code === 'string' ? b.code.trim() : '',
    label = typeof b.label === 'string' ? b.label.trim() : ''
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(code)) throw new InvalidInput()
  if (label.length < 1 || label.length > 120) throw new InvalidInput()
  if (typeof b.active !== 'boolean') throw new InvalidInput()
  if (b.department !== undefined && !(typeof b.department === 'string' && isUuid(b.department)))
    throw new InvalidInput()
  return {
    code,
    department: (b.department as string | undefined)?.toLowerCase(),
    label,
    active: b.active,
  }
}
export type Permissions = { grants: string[]; reason: string }
export function permissionsOf(body: unknown): Permissions {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['grants', 'reason'].includes(k))) throw new InvalidInput()
  if (!Array.isArray(b.grants) || b.grants.length > 500) throw new InvalidInput()
  const grants = b.grants.map((g) => {
    if (typeof g !== 'string' || !isUuid(g)) throw new InvalidInput()
    return g.toLowerCase()
  })
  if (new Set(grants).size !== grants.length) throw new InvalidInput()
  const reason = typeof b.reason === 'string' ? b.reason.trim() : ''
  if (reason.length < 1 || reason.length > 500) throw new InvalidInput()
  return { grants: grants.sort(), reason }
}
