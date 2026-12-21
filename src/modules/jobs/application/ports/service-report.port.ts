/** One finished service, in words a customer can read. No costs, comments or workshop names. */
export type ServiceResult = {
  work: string
  service: string
  description: string
  tests: string
  parts: string[]
  evidence: string[]
}
export type ServiceReport = {
  id: string
  ref: string
  closed_at?: string
  completed_services: ServiceResult[]
  documents: string[]
}
export type ServiceReportRead = ServiceReport | 'not_found' | 'not_released'
export interface ServiceReportPort {
  report(job: string, principal: string): Promise<ServiceReportRead>
}
