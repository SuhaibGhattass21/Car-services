import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

/** Proposed limits. Not approved policy. */
export const FILE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const
export const MAX_FILE_BYTES = 25 * 1024 * 1024
export const MAX_PENDING_UPLOADS = 20
export const GRANT_MINUTES = 15
/** A guest may upload only for their own request, and only for these purposes. */
export const GUEST_PURPOSES = ['intake', 'deposit_proof']

export type FileStart = {
  media_type: string
  bytes: number
  checksum: string
  previous?: string
  purpose: string
  target?: string
}
const SHA256 = /^[0-9a-f]{64}$/
const PURPOSE = /^[a-z][a-z0-9_]{1,39}$/
const uuid = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
const keysOnly = (body: unknown, keys: string[]) => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !keys.includes(k))) throw new InvalidInput()
  return b
}
export function fileStartOf(body: unknown): FileStart {
  const b = keysOnly(body, ['media_type', 'bytes', 'checksum', 'previous', 'purpose', 'target'])
  if (typeof b.media_type !== 'string' || !(FILE_TYPES as readonly string[]).includes(b.media_type))
    throw new InvalidInput()
  if (
    typeof b.bytes !== 'number' ||
    !Number.isInteger(b.bytes) ||
    b.bytes < 1 ||
    b.bytes > MAX_FILE_BYTES
  )
    throw new InvalidInput()
  if (typeof b.checksum !== 'string' || !SHA256.test(b.checksum)) throw new InvalidInput()
  if (typeof b.purpose !== 'string' || !PURPOSE.test(b.purpose)) throw new InvalidInput()
  const v: FileStart = {
    media_type: b.media_type,
    bytes: b.bytes,
    checksum: b.checksum,
    purpose: b.purpose,
  }
  if (b.previous !== undefined) v.previous = uuid(b.previous)
  if (b.target !== undefined) v.target = uuid(b.target)
  return v
}
export function fileCompleteOf(body: unknown): { checksum: string } {
  const b = keysOnly(body, ['checksum'])
  if (typeof b.checksum !== 'string' || !SHA256.test(b.checksum)) throw new InvalidInput()
  return { checksum: b.checksum }
}
