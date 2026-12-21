export type FieldAssignment = {
  id: string
  job: string
  origin: string
  destination?: string
  route?: string
  eta?: string
  state: string
}
export type FieldBrief = {
  job: string
  vehicle: { make: string; model: string; model_year: number; plate: string }
  contact: string
  phone: string
  issue: string
  hazard: boolean
  checklist_ids: string[]
}
export type FieldWork = { id: string; item: string; scope: string; state: string; due?: string }
/** The crew sees the brief and the work only while the assignment is still live. */
export const BRIEF_STATES = ['assigned', 'accepted', 'arrived']
/** Only work that has been authorized, and is not finished, is shown to the field. */
export const FIELD_WORK_STATES = ['authorized', 'in_progress']
export const fieldListing = 'field:assignments'
export const fieldWorkListing = (dispatch: string) => `field:work:${dispatch}`
