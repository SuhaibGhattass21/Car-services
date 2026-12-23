/** What a customer sees of their own case. Owner, priority, summary and resolution stay internal. */
export type MyCase = {
  id: string
  version: number
  ref: string
  kind: string
  opened: string
  state: string
  created_at: string
  updated_at: string
}
export const MY_CASES_LISTING = 'my-cases'
