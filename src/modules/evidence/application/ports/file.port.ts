import type { Receipt } from '../../../../shared/receipt'
import { type FileStart } from '../../domain/rules/file.rules'

/** Who is calling: a signed-in person, or a guest holding a capability for one request. */
export type FileCaller =
  | {
      guest: false
      principal: string
      customer: boolean
      all: boolean
      department: boolean
      assigned: boolean
    }
  | { guest: true; request: string }
export type FileMeta = {
  id: string
  version: number
  state: string
  object_key: string
  media_type: string
  bytes: number
  checksum: string
}
export type FileOutcome<T> =
  | { outcome: 'done' | 'replay'; value: T }
  | {
      outcome:
        | 'conflict'
        | 'not_found'
        | 'invalid_state'
        | 'bad_previous'
        | 'too_many'
        | 'restricted'
        | 'not_clean'
    }
export interface FilePort {
  start(i: {
    id: string
    objectKey: string
    value: FileStart
    caller: FileCaller
    key: string
    requestHash: string
    correlation: string
  }): Promise<FileOutcome<{ id: string }>>
  meta(id: string, caller: FileCaller): Promise<FileMeta | null>
  complete(i: {
    id: string
    caller: FileCaller
    key: string
    requestHash: string
    correlation: string
  }): Promise<FileOutcome<Receipt>>
  status(id: string, caller: FileCaller): Promise<{ id: string; state: string } | null>
  access(
    id: string,
    caller: Extract<FileCaller, { guest: false }>,
  ): Promise<FileOutcome<{ object_key: string }>>
  /** The export this file is the result of, if it is one: who asked, what for, and its state. */
  exportOf(
    id: string,
  ): Promise<{ requester: string; report: string; state: string; expires?: string } | null>
}
