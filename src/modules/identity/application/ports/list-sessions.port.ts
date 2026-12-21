import { type SessionQuery } from '../../domain/rules/session-query.rules'

export type SessionRow = {
  id: string
  device: string
  created_at: Date
  expires_at: Date
  mfa_at: Date | null
  mark: string
}
export interface SessionDirectoryPort {
  /** Reads one extra row so the caller can tell whether another page exists. */
  read(q: SessionQuery): Promise<SessionRow[]>
}
