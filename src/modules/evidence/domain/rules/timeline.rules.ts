/** What the owner, or a representative with a current authorization, reads of a job's progress. */
export type TimelineEntry = {
  id: string
  code: string
  message_ar: string
  message_en: string
  eta?: string
  published: string
}
export const timelineListing = (job: string) => 'timeline:' + job
