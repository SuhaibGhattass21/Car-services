/** Days of priority after-sales review that follow a completed handover or, without custody, job closure (BR-DEL-08). */
export const CALLBACK_DAYS = 14
/**
 * What the owner is told about the priority review period. It is a review window, not a warranty countdown:
 * it grants no free work, payment waiver or coverage. Before it starts there are no dates.
 */
export type CallbackWindow = { begins?: string; ends?: string; priority: boolean }
