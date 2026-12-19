import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

/** Records a file may be attached to. Each resolves to one request, so reach follows the request's work. */
export const ATTACHMENT_TARGETS = ['request', 'job', 'work_order', 'handover'] as const
/** From narrowest to widest: private, related (assigned staff), operations (department staff), customer (also the request's owner). */
export const VISIBILITIES = ['private', 'related', 'operations', 'customer'] as const
export type Visibility = (typeof VISIBILITIES)[number]
export type NewAttachment = {
  asset: string
  target_type: (typeof ATTACHMENT_TARGETS)[number]
  target: string
  purpose: string
  visibility: Visibility
}
export type Attachment = NewAttachment & {
  id: string
  version: number
  created_at: string
  updated_at: string
}
export type AttachmentFilters = { asset?: string }

const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
export function attachmentOf(body: unknown): NewAttachment {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  const keys = ['asset', 'target_type', 'target', 'purpose', 'visibility']
  if (Object.keys(b).some((k) => !keys.includes(k)) || keys.some((k) => b[k] === undefined))
    throw new InvalidInput()
  if (
    typeof b.target_type !== 'string' ||
    !(ATTACHMENT_TARGETS as readonly string[]).includes(b.target_type)
  )
    throw new InvalidInput()
  if (typeof b.visibility !== 'string' || !(VISIBILITIES as readonly string[]).includes(b.visibility))
    throw new InvalidInput()
  if (typeof b.purpose !== 'string' || !/^[a-z][a-z0-9_]{1,39}$/.test(b.purpose))
    throw new InvalidInput()
  return {
    asset: id(b.asset),
    target_type: b.target_type as NewAttachment['target_type'],
    target: id(b.target),
    purpose: b.purpose,
    visibility: b.visibility as Visibility,
  }
}
export function attachmentFiltersOf(q: Record<string, unknown>): AttachmentFilters {
  const f: AttachmentFilters = {}
  if (q.asset !== undefined) f.asset = id(q.asset)
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const attachmentListing = (f: AttachmentFilters) => 'attachments:' + JSON.stringify([f.asset])
