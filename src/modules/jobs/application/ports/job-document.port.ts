/** The ids of the documents a customer may open for a job. */
export type JobDocuments = {
  quotes: string[]
  invoices: string[]
  handovers: string[]
  assets: string[]
  surveys: string[]
  warranties: string[]
  disclosures: string[]
}
export interface JobDocumentPort {
  /** Null when the job is not this principal's. */
  documents(job: string, principal: string): Promise<JobDocuments | null>
}
