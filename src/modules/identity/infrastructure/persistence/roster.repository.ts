import type { DataSource } from 'typeorm'
import type { Roster } from '../../application/ports/roster.port'

const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`

export class PostgresRoster implements Roster {
  constructor(private readonly db: DataSource) {}
  own(p: Parameters<Roster['own']>[0], w: Parameters<Roster['own']>[1], self: string) {
    // Paged by start time, so the cursor mark is the shift's start.
    return this.db.query(
      `select s.id,${T('s.starts')} starts,${T('s.ends')} ends,s.state,${T('s.starts')} mark
 from shift s join staff w ON w.id=s.staff
 where w.actor=$1 AND s.starts<$3 AND s.ends>$2
 AND ($4::timestamptz IS NULL OR s.updated_at>$4)
 AND ($5::timestamptz IS NULL OR (s.starts,s.id)>($5,$6::uuid))
 ORDER BY s.starts,s.id LIMIT $7`,
      [
        self,
        w.starts,
        w.ends,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
  }
}
