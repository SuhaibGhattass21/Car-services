import { Denied } from '../../identity/application/staff-login'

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
  /** What is actually stored under the key, or null when nothing is. */
  inspect(key: string): Promise<{ bytes: number; checksum: string; media_type: string } | null>
}
const off = () => new Denied(503, 'STORAGE_UNAVAILABLE', 'File storage is not available')
/** Fails closed until a storage provider is approved and configured. */
export class UnavailableStorage implements ObjectStorage {
  async uploadGrant(): Promise<never> {
    throw off()
  }
  async accessGrant(): Promise<never> {
    throw off()
  }
  async inspect(): Promise<never> {
    throw off()
  }
}
/** A provider failure is a 503 for the caller. The provider's own error never leaves the server. */
export async function viaStorage<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (e) {
    throw e instanceof Denied ? e : off()
  }
}
