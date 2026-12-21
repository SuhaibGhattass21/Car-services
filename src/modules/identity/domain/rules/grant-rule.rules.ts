import { GRANT_SCOPES } from '../enums/grant-scope.enum'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export type GrantScope = (typeof GRANT_SCOPES)[number]
export type NewGrantRule = { role: string; operation: string; scope: GrantScope; active: boolean }
export type GrantRule = NewGrantRule & {
  id: string
  version: number
  created_at: string
  updated_at: string
}
export function grantRuleOf(body: unknown): NewGrantRule {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['role', 'operation', 'scope', 'active'].includes(k)))
    throw new InvalidInput()
  if (typeof b.role !== 'string' || !isUuid(b.role)) throw new InvalidInput()
  if (typeof b.operation !== 'string' || b.operation.length < 1 || b.operation.length > 100)
    throw new InvalidInput()
  if (typeof b.scope !== 'string' || !(GRANT_SCOPES as readonly string[]).includes(b.scope))
    throw new InvalidInput()
  if (typeof b.active !== 'boolean') throw new InvalidInput()
  return {
    role: b.role.toLowerCase(),
    operation: b.operation,
    scope: b.scope as GrantScope,
    active: b.active,
  }
}
