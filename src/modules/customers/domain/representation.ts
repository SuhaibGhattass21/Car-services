export type Representation = {
  id: string
  request: string
  pickup: boolean
  collection: boolean
  can_request: boolean
}
/** Cursors have no filters to bind to, only the listing itself. */
export const representationListing = () => 'me-representations'
