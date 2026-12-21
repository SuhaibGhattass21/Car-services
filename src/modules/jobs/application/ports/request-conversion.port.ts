import type { RequestReach } from './request.port'

export type Conversion = { id: string; state: string; job_id?: string; blockers: string[] }
export interface RequestConversionPort {
  /** 'not_found' when the request is absent or outside the caller's reach. */
  read(request: string, principal: string, reach: RequestReach): Promise<Conversion | 'not_found'>
}
