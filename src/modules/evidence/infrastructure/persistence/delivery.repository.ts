import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { DeliveryPort } from '../../application/ports/delivery.port'
import type { MilestoneAudience } from '../../domain/rules/delivery.rules'

export class DeliveryRepository implements DeliveryPort {
  constructor(private readonly db: DataSource) {}
  async audience(milestone: string): Promise<MilestoneAudience | null> {
    const m = (
      await this.db.query(
        `select m.id milestone,m.code,m.message_ar,m.message_en,j.request,
 (select c.id from customer c join principal x on x.id=c.actor where c.id=j.owner AND x.state='active') customer,
 (select c.actor from customer c join principal x on x.id=c.actor where c.id=j.owner AND x.state='active') actor
 from milestone m join job j on j.id=m.job where m.id=$1`,
        [milestone],
      )
    )[0]
    if (!m) return null
    const devices = m.actor
      ? await this.db.query(
          `select id,platform,token_cipher cipher from push_device where actor=$1 AND revoked_at IS NULL order by created_at,id`,
          [m.actor],
        )
      : []
    const { actor: _actor, ...rest } = m
    return { ...rest, devices }
  }
  async ensure(i: Parameters<DeliveryPort['ensure']>[0]) {
    // In-app is delivered the moment it exists; push waits for the provider. Saving twice finds the first.
    const inApp = i.channel === 'in_app'
    await this.db.query(
      `insert into notification(id,customer,request,milestone,channel,dedupe,template_code,state,sent)
 values($1,$2,$3,$4,$5,$6,$7,$8,case when $9 then now() end) on conflict (dedupe) do nothing`,
      [
        randomUUID(),
        i.customer,
        i.request,
        i.milestone,
        i.channel,
        i.key,
        i.template,
        inApp ? 'sent' : 'pending',
        inApp,
      ],
    )
    return (await this.db.query(`select id,state from notification where dedupe=$1`, [i.key]))[0]
  }
  async markSent(id: string, references: string[]) {
    await this.db.transaction(async (m) => {
      await m.query(
        `update notification set state='sent',sent=now(),version=version+1,updated_at=now() where id=$1 AND state='pending'`,
        [id],
      )
      // The provider's references are kept in the history: they are how a message is traced back to the provider.
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,NULL,'notification_sent','notification',$2,$3,$4,now())`,
        [randomUUID(), id, JSON.stringify({ references }), randomUUID()],
      )
    })
  }
  async markFailed(id: string, reason: string) {
    await this.db.transaction(async (m) => {
      await m.query(
        `update notification set state='failed',version=version+1,updated_at=now() where id=$1 AND state='pending'`,
        [id],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,NULL,'notification_failed','notification',$2,$3,$4,now())`,
        [randomUUID(), id, JSON.stringify({ reason }), randomUUID()],
      )
    })
  }
  async revokeDevice(id: string) {
    await this.db.query(
      `update push_device set revoked_at=now(),updated_at=now(),version=version+1 where id=$1 AND revoked_at IS NULL`,
      [id],
    )
  }
}
