import type { DataSource } from 'typeorm'
import type { NotificationPort } from '../../application/ports/notification.port'
import {
  VISIBLE_CHANNEL,
  VISIBLE_STATES,
  type MyNotification,
} from '../../domain/rules/notification.rules'

const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`

export class NotificationRepository implements NotificationPort {
  constructor(private readonly db: DataSource) {}
  async listMine(principal: string, p: Parameters<NotificationPort['listMine']>[1]) {
    const rows = await this.db.query(
      `select n.id,n.template_code,n.milestone,n.state,${T('n.sent')} sent,${T('n.read_at')} read_at,
 ${T('n.updated_at')} mark
 from notification n
 where n.customer=(select c.id from customer c join principal x on x.id=c.actor where x.id=$1 AND x.state='active')
 AND n.channel=$2 AND n.state=any($3::text[])
 AND ($4::timestamptz IS NULL OR n.updated_at>$4)
 AND ($5::timestamptz IS NULL OR (n.updated_at,n.id)>($5,$6::uuid))
 ORDER BY n.updated_at,n.id LIMIT $7`,
      [
        principal,
        VISIBLE_CHANNEL,
        VISIBLE_STATES,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map((x: Record<string, unknown>) => {
      for (const k of Object.keys(x)) if (x[k] === null) delete x[k]
      return x as unknown as MyNotification & { mark: string }
    })
  }
}
