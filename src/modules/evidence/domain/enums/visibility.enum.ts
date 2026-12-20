/** From narrowest to widest: private, related (assigned staff), operations (department staff), customer (also the request's owner). */
export const VISIBILITIES = ['private', 'related', 'operations', 'customer'] as const
export type Visibility = (typeof VISIBILITIES)[number]
