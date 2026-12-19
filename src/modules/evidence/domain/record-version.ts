import { InvalidInput } from '../../identity/domain/credentials'

/** Records whose version can be looked up. Each is read through the grants that already guard it. */
export const VERSIONED = [
  'department',
  'role',
  'lookup',
  'service',
  'template',
  'policy',
  'staff',
  'task',
  'exception_record',
  'attachment',
] as const
export type VersionedType = (typeof VERSIONED)[number]
export function versionQueryOf(q: Record<string, unknown>): VersionedType {
  if (Object.keys(q).some((k) => k !== 'target_type')) throw new InvalidInput()
  if (typeof q.target_type !== 'string' || !(VERSIONED as readonly string[]).includes(q.target_type))
    throw new InvalidInput()
  return q.target_type as VersionedType
}
