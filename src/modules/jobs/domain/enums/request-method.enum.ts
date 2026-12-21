export const REQUEST_METHODS = ['roadside', 'onsite', 'pickup', 'dropoff', 'tow', 'undecided'] as const
export type RequestMethod = (typeof REQUEST_METHODS)[number]
