import type { VersionedType } from '../../domain/rules/record-version.rules'

export type VersionReach = {
  customer: boolean
  all: boolean
  department: boolean
  own: boolean
  related: boolean
}
export interface RecordVersionPort {
  version(type: VersionedType, id: string, self: string, r: VersionReach): Promise<number | null>
}
