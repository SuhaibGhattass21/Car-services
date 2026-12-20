export type Receipt = {
  id: string
  version: number
  state: string
  correlation: string
  related?: string[]
}
export type Outcome<T = Receipt> =
  | { outcome: 'done' | 'replay'; receipt: T }
  | {
      outcome: 'conflict' | 'duplicate' | 'stale' | 'not_found' | 'unknown_department' | 'foreign_grant'
    }
