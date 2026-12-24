import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { NotificationPort, ReadOutcome } from '../../application/ports/notification.port'
import {
  VISIBLE_CHANNEL,
  VISIBLE_STATES,
  type MyNotification,
} from '../../domain/rules/notification.rules'

const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`

const stop = (outcome: string) => new Stop<ReadOutcome>({ outcome })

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
  markRead(i: Parameters<NotificationPort['markRead']>[0]) {
    const scope = 'post_notifications_id_read'
    return stopping<ReadOutcome>(this.db, async (m) => {
      // Only a delivered in-app message of this customer can be read; anything else is not theirs to see.
      const n = (
        await m.query(
          `select n.id,n.version,n.state from notification n
 where n.id=$1 AND n.channel=$2 AND n.state=any($3::text[])
 AND n.customer=(select c.id from customer c join principal x on x.id=c.actor where x.id=$4 AND x.state='active')
 for update of n`,
          [i.id, VISIBLE_CHANNEL, VISIBLE_STATES, i.principal],
        )
      )[0]
      if (!n) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      let version = n.version
      if (n.state !== 'read') {
        await m.query(
          `update notification set state='read',read_at=now(),version=version+1,updated_at=now() where id=$1`,
          [n.id],
        )
        version += 1
        await m.query(
          `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,correlation,occurred)
 values($1,$2,'notification_read','notification',$3,$4,$5,$6,now())`,
          [
            randomUUID(),
            i.principal,
            n.id,
            JSON.stringify({ state: 'sent' }),
            JSON.stringify({ state: 'read' }),
            i.correlation,
          ],
        )
      }
      const receipt: Receipt = { id: n.id, version, state: 'read', correlation: i.correlation }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
