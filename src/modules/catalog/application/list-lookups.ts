import { key, Lookup, Query } from '../domain/lookup'
export interface Directory {
  read(q: Query): Promise<(Lookup & { mark: string })[]>
}
export class ListLookups {
  constructor(private readonly directory: Directory) {}
  async execute(q: Query) {
    const rows = await this.directory.read(q)
    const page = rows.slice(0, q.limit),
      last = page.at(-1)
    const next_cursor =
      rows.length > page.length && last
        ? Buffer.from(JSON.stringify([key(q), last.mark, last.id])).toString('base64url')
        : undefined
    const items = page.map(({ id, code, label_en, label_ar, parent }) => ({
      id,
      code,
      label_en,
      label_ar,
      parent: parent ?? undefined,
    }))
    return { items, next_cursor }
  }
}
