/** Source of the current time, so rules that depend on it can be tested. */
export interface Clock {
  now(): Date
}
export const systemClock: Clock = { now: () => new Date() }
