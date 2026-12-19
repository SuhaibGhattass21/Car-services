import { InvalidInput } from '../../identity/domain/credentials'

/** Master data that may be archived. Anything else is refused. */
export const ARCHIVABLE = ['department', 'role', 'lookup'] as const
/** Allow-listed directory labels and contact details. Never workflow state, prices or grants. */
export const METADATA_FIELDS = {
  department: ['name_ar', 'name_en'],
  role: ['label'],
  lookup: ['label_en', 'label_ar'],
  staff: ['contact', 'job_title'],
} as const
export type MetadataTarget = keyof typeof METADATA_FIELDS
export type Archive = { target_type: (typeof ARCHIVABLE)[number]; reason: string }
export type MetadataChange = { target_type: MetadataTarget; changes: Record<string, string | null> }

const obj = (v: unknown, keys: string[]) => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new InvalidInput()
  const b = v as Record<string, unknown>
  if (Object.keys(b).some((k) => !keys.includes(k))) throw new InvalidInput()
  return b
}
export function archiveOf(body: unknown): Archive {
  const b = obj(body, ['target_type', 'reason'])
  if (typeof b.target_type !== 'string' || !(ARCHIVABLE as readonly string[]).includes(b.target_type))
    throw new InvalidInput()
  if (typeof b.reason !== 'string' || b.reason.trim().length < 1 || b.reason.length > 1000)
    throw new InvalidInput()
  return { target_type: b.target_type as Archive['target_type'], reason: b.reason.trim() }
}
export function metadataOf(body: unknown): MetadataChange {
  const b = obj(body, ['target_type', 'changes'])
  if (typeof b.target_type !== 'string' || !(b.target_type in METADATA_FIELDS)) throw new InvalidInput()
  const type = b.target_type as MetadataTarget
  const fields: readonly string[] = METADATA_FIELDS[type]
  const c = obj(b.changes, [...fields])
  if (Object.keys(c).length === 0) throw new InvalidInput()
  const changes: Record<string, string | null> = {}
  for (const [k, v] of Object.entries(c)) {
    // Only a contact may be cleared. Labels and titles always have a value.
    if (v === null && k === 'contact') changes[k] = null
    else if (typeof v === 'string' && v.trim().length >= 1 && v.length <= 200) changes[k] = v.trim()
    else throw new InvalidInput()
  }
  return { target_type: type, changes }
}
