import { storageOff, type ObjectStorage } from '../../application/ports/storage.port'
/** Fails closed until a storage provider is approved and configured. */
export class UnavailableStorage implements ObjectStorage {
  async uploadGrant(): Promise<never> {
    throw storageOff()
  }
  async put(): Promise<never> {
    throw storageOff()
  }
  async accessGrant(): Promise<never> {
    throw storageOff()
  }
  async inspect(): Promise<never> {
    throw storageOff()
  }
}
