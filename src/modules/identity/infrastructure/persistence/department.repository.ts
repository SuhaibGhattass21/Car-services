import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Departments, Receipt } from '../../application/ports/department.port'
import type { Department } from '../../domain/rules/department.rules'

const COLS = `id,version,code,name_ar,name_en,active,
 to_char(created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') created_at,
 to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') updated_at`
class Replay extends Error {}
class Duplicate extends Error {}

export class PostgresDepartments implements Departments {
  constructor(private readonly db: DataSource) {}
  list(p: Parameters<Departments['list']>[0]) {
    return this.db.query(
      `select ${COLS},
 to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') mark
 from department where ($1::timestamptz IS NULL OR updated_at>$1)
 AND ($2::timestamptz IS NULL OR (updated_at,id)>($2,$3::uuid))
 ORDER BY updated_at,id LIMIT $4`,
      [p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
  }
  async find(id: string): Promise<Department | null> {
    return (await this.db.query(`select ${COLS} from department where id=$1`, [id]))[0] ?? null
  }
  async create(i: Parameters<Departments['create']>[0]) {
    try {
      return await this.db.transaction(async (m) => {
        const claimed = await m.query(
          `insert into dedup(id,scope,key,request_hash,result,expires)
 values($1,'post_departments',$2,$3,$4::jsonb,now()+interval '24 hours')
 on conflict (scope,key) do nothing returning id`,
          [randomUUID(), i.key, i.requestHash, JSON.stringify(i.receipt)],
        )
        if (claimed.length === 0) throw new Replay()
        const dup = await m.query(
          `insert into department(id,code,name_ar,name_en,active) values($1,$2,$3,$4,$5)
 on conflict (code) do nothing returning id`,
          [i.id, i.value.code, i.value.name_ar, i.value.name_en, i.value.active],
        )
        // A taken code rolls back the key too, so the caller can retry with another code under a new key.
        if (dup.length === 0) throw new Duplicate()
        await m.query(
          `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'department_create','department',$3,$4,$5,now())`,
          [
            randomUUID(),
            i.actor,
            i.id,
            JSON.stringify({ code: i.value.code, active: i.value.active }),
            i.correlation,
          ],
        )
        return { outcome: 'created' as const, receipt: i.receipt }
      })
    } catch (e) {
      if (e instanceof Duplicate) return { outcome: 'duplicate' as const, receipt: i.receipt }
      if (!(e instanceof Replay)) throw e
    }
    const prior = await this.db.query(
      `select request_hash,result from dedup where scope='post_departments' AND key=$1`,
      [i.key],
    )
    if (prior[0]?.request_hash !== i.requestHash || !prior[0].result)
      return { outcome: 'conflict' as const, receipt: i.receipt }
    return { outcome: 'replay' as const, receipt: prior[0].result as Receipt }
  }
}
