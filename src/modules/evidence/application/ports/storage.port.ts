import { DomainError } from '../../../../shared/errors'

/** Injection token for the storage provider. */
export const STORAGE = Symbol('STORAGE')
/** Private object storage. A real provider is an adapter added only when activated. */
export interface ObjectStorage {
  /** A short-lived URL the client uploads to. The service never stores it. */
  uploadGrant(i: {
    key: string
    media_type: string
    bytes: number
    checksum: string
    expires: Date
  }): Promise<string>
  /** A short-lived URL to read one clean object. */
  accessGrant(i: { key: string; expires: Date }): Promise<string>
  /** Writes one object the server itself produced, such as a generated report. */
  put(i: { key: string; media_type: string; body: Buffer }): Promise<void>
  /** What is actually stored under the key, or null when nothing is. */
  inspect(key: string): Promise<{ bytes: number; checksum: string; media_type: string } | null>
}
export const storageOff = () =>
  new DomainError('unavailable', 'STORAGE_UNAVAILABLE', 'File storage is not available')
/** A provider failure is a 503 for the caller. The provider's own error never leaves the server. */
export async function viaStorage<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (e) {
    throw e instanceof DomainError ? e : storageOff()
  }
}
