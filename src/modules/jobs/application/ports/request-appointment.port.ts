export type RequestAppointment = {
  id: string
  requested: string
  confirmed?: string
  method: string
  location: string
  state: string
}
export interface RequestAppointmentPort {
  /** 'no_request' when the request is not this principal's, 'none' when it has no live appointment. */
  current(request: string, principal: string): Promise<RequestAppointment | 'no_request' | 'none'>
}
