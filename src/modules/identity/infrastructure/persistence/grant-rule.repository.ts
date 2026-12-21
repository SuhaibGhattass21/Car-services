import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { GrantOutcome, GrantRules } from '../../application/ports/grant-rule.port'
import type { Receipt } from '../../../../shared/receipt'
import type { GrantRule } from '../../domain/rules/grant-rule.rules'
import { claimKey, Stop, stopping } from '../../../../shared/idempotency'

const stamp = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `id,version,role,operation,scope,active,${stamp('created_at')} created_at,${stamp('updated_at')} updated_at`

export class PostgresGrantRules implements GrantRules {
  constructor(private readonly db: DataSource) {}
  list(p: Parameters<GrantRules['list']>[0]) {
    return this.db.query(
      `select ${COLS},${stamp('updated_at')} mark from grant_rule
 where ($1::uuid IS NULL OR role=$1)
 AND ($2::timestamptz IS NULL OR updated_at>$2)
 AND ($3::timestamptz IS NULL OR (updated_at,id)>($3,$4::uuid))
 ORDER BY updated_at,id LIMIT $5`,
      [p.role ?? null, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
  }
  async find(id: string): Promise<GrantRule | null> {
    return (await this.db.query(`select ${COLS} from grant_rule where id=$1`, [id]))[0] ?? null
  }
  create(i: Parameters<GrantRules['create']>[0]) {
    return stopping<GrantOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, 'post_grant_rules', i.key, i.requestHash, i.receipt)
      const role = await m.query(`select 1 from role where id=$1`, [i.value.role])
      if (!role[0]) throw new Stop<GrantOutcome>({ outcome: 'unknown_role' })
      const ins = await m.query(
        `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,$4,$5)
 on conflict (role,operation,scope) do nothing returning id`,
        [i.id, i.value.role, i.value.operation, i.value.scope, i.value.active],
      )
      if (ins.length === 0) throw new Stop<GrantOutcome>({ outcome: 'duplicate' })
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'grant_rule_create','grant_rule',$3,$4,$5,now())`,
        [randomUUID(), i.actor, i.id, JSON.stringify(i.value), i.correlation],
      )
      return { outcome: 'done', receipt: i.receipt }
    })
  }
}
