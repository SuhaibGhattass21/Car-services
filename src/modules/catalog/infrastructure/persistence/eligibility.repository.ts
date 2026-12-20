import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, Stop, stopping } from '../../../../shared/idempotency'
import type { EligibilityOutcome, EligibilityPort } from '../../application/ports/eligibility.port'

const stop = (outcome: Exclude<EligibilityOutcome['outcome'], 'done' | 'replay'>) =>
  new Stop<EligibilityOutcome>({ outcome } as EligibilityOutcome)
const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `id,version,service,make,model,from_year,to_year,${T('created_at')} created_at,${T('updated_at')} updated_at`
const shape = (r: Record<string, unknown>) => {
  for (const k of ['model', 'from_year', 'to_year']) if (r[k] === null) delete r[k]
  return r as never
}

export class EligibilityRepository implements EligibilityPort {
  constructor(private readonly db: DataSource) {}
  async list(p: Parameters<EligibilityPort['list']>[0], f: Parameters<EligibilityPort['list']>[1]) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from eligibility
 where ($1::uuid IS NULL OR service=$1) AND ($2::uuid IS NULL OR make=$2) AND ($3::uuid IS NULL OR model=$3)
 AND ($4::timestamptz IS NULL OR updated_at>$4)
 AND ($5::timestamptz IS NULL OR (updated_at,id)>($5,$6::uuid))
 ORDER BY updated_at,id LIMIT $7`,
      [
        f.service ?? null,
        f.make ?? null,
        f.model ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string) {
    const r = (await this.db.query(`select ${COLS} from eligibility where id=$1`, [id]))[0]
    return r ? shape(r) : null
  }
  create(i: Parameters<EligibilityPort['create']>[0]) {
    return stopping<EligibilityOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, 'post_eligibilities', i.key, i.requestHash, i.receipt)
      const v = i.value
      if (!(await m.query(`select 1 from service where id=$1`, [v.service]))[0])
        throw stop('unknown_service')
      if (!(await m.query(`select 1 from lookup where id=$1 AND family='make' AND active`, [v.make]))[0])
        throw stop('unknown_make')
      if (v.model) {
        const model = (
          await m.query(`select parent from lookup where id=$1 AND family='model' AND active`, [v.model])
        )[0]
        if (!model) throw stop('unknown_model')
        if (model.parent !== v.make) throw stop('model_of_other_make')
      }
      // The same service, make and model may not be covered twice for the same years. A missing bound is open.
      await m.query(`select pg_advisory_xact_lock(hashtext('post_eligibilities'))`)
      if (
        (
          await m.query(
            `select 1 from eligibility where service=$1 AND make=$2 AND model IS NOT DISTINCT FROM $3::uuid
 AND (from_year IS NULL OR $5::int IS NULL OR from_year<=$5::int)
 AND (to_year IS NULL OR $4::int IS NULL OR to_year>=$4::int) limit 1`,
            [v.service, v.make, v.model ?? null, v.from_year ?? null, v.to_year ?? null],
          )
        )[0]
      )
        throw stop('overlap')
      await m.query(
        `insert into eligibility(id,service,make,model,from_year,to_year) values($1,$2,$3,$4,$5,$6)`,
        [i.id, v.service, v.make, v.model ?? null, v.from_year ?? null, v.to_year ?? null],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'eligibility_create','eligibility',$3,$4,$5,now())`,
        [randomUUID(), i.actor, i.id, JSON.stringify(v), i.correlation],
      )
      return { outcome: 'done', receipt: i.receipt }
    })
  }
}
