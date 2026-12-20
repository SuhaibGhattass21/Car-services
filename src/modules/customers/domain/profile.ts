import { InvalidInput } from '../../identity/domain/credentials'

export type Profile = { full_name: string; phone: string; email?: string; version: number }
export type ProfilePatch = { full_name?: string; email?: string }
/** Proposed limits. Not approved policy. */
export const MAX_NAME = 200
export function profilePatchOf(body: unknown): ProfilePatch {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['full_name', 'email'].includes(k))) throw new InvalidInput()
  const p: ProfilePatch = {}
  if (b.full_name !== undefined) {
    if (
      typeof b.full_name !== 'string' ||
      b.full_name.trim().length < 1 ||
      b.full_name.length > MAX_NAME
    )
      throw new InvalidInput()
    p.full_name = b.full_name.trim()
  }
  if (b.email !== undefined) {
    if (
      typeof b.email !== 'string' ||
      b.email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email)
    )
      throw new InvalidInput()
    p.email = b.email.trim().toLowerCase()
  }
  if (Object.keys(p).length === 0) throw new InvalidInput()
  return p
}
