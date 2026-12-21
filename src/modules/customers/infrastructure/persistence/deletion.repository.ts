import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { DeletionOutcome, DeletionPort } from '../../application/ports/deletion.port'
import { DEFAULT_SUMMARY } from '../../domain/rules/deletion.rules'

const stop = (outcome: 'pending' | 'no_customer') =>
  new Stop<DeletionOutcome>({ outcome } as DeletionOutcome)
const OPENED = `to_char(s.opened at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`

export class DeletionRepository implements DeletionPort {
  constructor(private readonly db: DataSource) {}
  async current(principal: string) {
    // Review notes and the reason stay out of what the customer sees.
    return (
      (
        await this.db.query(
          `select s.id,s.ref,s.state,${OPENED} opened from support_case s
 where s.kind='deletion' AND s.state<>'closed' AND s.customer=(select id from customer where actor=$1)
 ORDER BY s.opened DESC,s.id LIMIT 1`,
          [principal],
        )
      )[0] ?? null
    )
  }
  request(i: Parameters<DeletionPort['request']>[0]) {
    const scope = 'post_me_deletion'
    return stopping<DeletionOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      const me = (await m.query(`select id from customer where actor=$1`, [i.actor]))[0]
      if (!me) throw stop('no_customer')
      await m.query(`select pg_advisory_xact_lock(hashtext($1))`, ['deletion:' + me.id])
      if (
        (
          await m.query(
            `select 1 from support_case where customer=$1 AND kind='deletion' AND state<>'closed'`,
            [me.id],
          )
        )[0]
      )
        throw stop('pending')
      await m.query(
        `insert into support_case(id,ref,customer,kind,summary,priority,opened,state)
 values($1,$2,$3,'deletion',$4,false,now(),'open')`,
        [
          i.id,
          'SC-' + i.id.replace(/-/g, '').slice(0, 12).toUpperCase(),
          me.id,
          i.value.reason ?? DEFAULT_SUMMARY,
        ],
      )
      // The reason may hold personal detail, so the log records only that one was given.
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'deletion_request','support_case',$3,$4,$5,now())`,
        [randomUUID(), i.actor, i.id, JSON.stringify({ reason_given: !!i.value.reason }), i.correlation],
      )
      const receipt: Receipt = { id: i.id, version: 1, state: 'open', correlation: i.correlation }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
