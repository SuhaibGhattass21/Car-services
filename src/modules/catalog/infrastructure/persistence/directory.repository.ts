import type { DataSource } from 'typeorm'
import type { DirectoryPort } from '../../application/ports/directory.port'
import type { Query } from '../../domain/rules/lookup.rules'
export class DirectoryRepository implements DirectoryPort {
  constructor(private readonly db: DataSource) {}
  read(q: Query) {
    return this.db.query(
      `select id,code,label_en,label_ar,parent,
 to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') mark
 from lookup where active AND family=$1 AND ($2::uuid is null OR parent=$2)
 AND ($3::timestamptz IS NULL OR updated_at>$3)
 AND ($4::timestamptz IS NULL OR (updated_at,id)>($4,$5::uuid))
 ORDER BY updated_at,id LIMIT $6`,
      [
        q.family,
        q.parent ?? null,
        q.updated_after ?? null,
        q.after?.[0] ?? null,
        q.after?.[1] ?? null,
        q.limit + 1,
      ],
    )
  }
}
