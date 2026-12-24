/** What the owner sees of recorded provider coverage. The provider, proof file and supplier details stay internal. */
export type JobWarranty = {
  id: string
  line: string
  terms: string
  starts?: string
  ends?: string
  start_event: string
  exclusions?: string
}
export const jobWarrantyListing = (job: string) => 'job-warranties:' + job
