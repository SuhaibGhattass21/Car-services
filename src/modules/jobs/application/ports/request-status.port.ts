export type RequestStatus = {
  id: string
  ref: string
  state: string
  version: number
  offer_id?: string
}
/** Who is asking: a customer account, or a guest holding the capability for one request. */
export type StatusParty = { principal: string } | { guest: string }
export interface RequestStatusPort {
  /** Null when the request is not this party's to see. */
  status(request: string, who: StatusParty): Promise<RequestStatus | null>
}
