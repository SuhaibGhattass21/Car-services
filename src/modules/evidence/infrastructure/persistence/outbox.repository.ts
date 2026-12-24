import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { OutboxPort } from '../../application/ports/outbox.port'
import {
  LEASE_MINUTES,
  MAX_ATTEMPTS,
  backoffSeconds,
  type DeliveryReason,
  type OutboxEvent,
} from '../../domain/rules/delivery.rules'

/** UPDATE ... RETURNING comes back as [rows, count] from this driver; plain selects come back as rows. */
const rowsOf = <T>(r: unknown): T[] =>
  Array.isArray(r) && Array.isArray(r[0]) ? (r[0] as T[]) : (r as T[])

export class OutboxRepository implements OutboxPort {
  /** `only` limits the worker to events about these aggregates; a worker for everything leaves it out. */
  constructor(
    private readonly db: DataSource,
    private readonly only?: string[],
  ) {}
  async claimDue() {
    const rows = rowsOf<OutboxEvent>(
      await this.db.query(
        `update outbox o set attempts=o.attempts+1,available=now()+make_interval(mins=>$1),
 version=o.version+1,updated_at=now()
 where o.id=(select id from outbox where delivered IS NULL AND attempts<$2 AND available<=now()
   AND ($3::uuid[] IS NULL OR aggregate=any($3::uuid[]))
   order by available,id limit 1 for update skip locked)
 returning o.id,o.topic,o.aggregate,o.attempts`,
        [LEASE_MINUTES, MAX_ATTEMPTS, this.only ?? null],
      ),
    )
    return rows[0] ?? null
  }
  async complete(id: string) {
    await this.db.query(
      `update outbox set delivered=now(),error=NULL,version=version+1,updated_at=now() where id=$1`,
      [id],
    )
  }
  async retryLater(id: string, failed: number, reason: DeliveryReason) {
    await this.db.query(
      `update outbox set available=now()+make_interval(secs=>$2),error=$3,version=version+1,updated_at=now()
 where id=$1 AND delivered IS NULL`,
      [id, backoffSeconds(failed), reason],
    )
  }
  async park(id: string, reason: DeliveryReason) {
    await this.db.transaction(async (m) => {
      // Tries are used up, so no worker takes it again until a person replays it.
      await m.query(
        `update outbox set attempts=$2,error=$3,version=version+1,updated_at=now() where id=$1 AND delivered IS NULL`,
        [id, MAX_ATTEMPTS, reason],
      )
      // The customer's history shows that the message did not reach them.
      await m.query(
        `update notification set state='failed',version=version+1,updated_at=now()
 where state='pending' AND milestone=(select aggregate from outbox where id=$1)`,
        [id],
      )
    })
  }
  async backlog() {
    const r = (
      await this.db.query(
        `select count(*) filter (where attempts<$1 AND available<=now())::int due,
 count(*) filter (where attempts<$1 AND available>now())::int waiting,
 count(*) filter (where attempts>=$1)::int exhausted,
 coalesce(extract(epoch from now()-min(available) filter (where attempts<$1 AND available<=now())),0)::int oldest_due_seconds
 from outbox where delivered IS NULL AND ($2::uuid[] IS NULL OR aggregate=any($2::uuid[]))`,
        [MAX_ATTEMPTS, this.only ?? null],
      )
    )[0]
    return r as { due: number; waiting: number; exhausted: number; oldest_due_seconds: number }
  }
  exhausted() {
    return this.db.query(
      `select id,topic,aggregate,attempts,error from outbox
 where delivered IS NULL AND attempts>=$1 AND ($2::uuid[] IS NULL OR aggregate=any($2::uuid[]))
 order by updated_at,id`,
      [MAX_ATTEMPTS, this.only ?? null],
    )
  }
  async replay(id: string) {
    return this.db.transaction(async (m) => {
      const rows = rowsOf<{ aggregate: string }>(
        await m.query(
          `update outbox set attempts=0,available=now(),error=NULL,version=version+1,updated_at=now()
 where id=$1 AND delivered IS NULL AND attempts>=$2 returning aggregate`,
          [id, MAX_ATTEMPTS],
        ),
      )
      if (!rows.length) return false
      // failed -> pending is the retry a person authorizes.
      await m.query(
        `update notification set state='pending',version=version+1,updated_at=now()
 where state='failed' AND milestone=$1`,
        [rows[0].aggregate],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,NULL,'outbox_replay','outbox',$2,NULL,$3,now())`,
        [randomUUID(), id, randomUUID()],
      )
      return true
    })
  }
}
