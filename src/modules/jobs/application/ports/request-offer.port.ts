export type RequestOffer = {
  id: string
  revision: number
  purpose: string
  fees: number
  deposit: number
  state: string
  components: { service?: string; description: string; amount: number }[]
}
export interface RequestOfferPort {
  /** 'no_request' when the request is not this principal's, 'none' when no offer is currently published. */
  current(request: string, principal: string): Promise<RequestOffer | 'no_request' | 'none'>
}
