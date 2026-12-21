import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { JobReach } from '../../application/ports/dispatch-create.port'
import type { CreateDistrictOutcome, DistrictPort } from '../../application/ports/district.port'

const T = (a: string, c: string) =>
  `to_char(${a}.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `d.id,d.version,d.code,d.name,d.boundary,d.active,${T('d', 'created_at')} created_at,${T('d', 'updated_at')} updated_at`
const stop = (outcome: 'conflict' | 'duplicate_code') =>
  new Stop<CreateDistrictOutcome>({ outcome } as CreateDistrictOutcome)
// $1 all, $2 department, $3 assigned, $4 caller's principal. The reach every job operation uses.
const JOB_REACH = `($1::boolean OR j.coordinator=(select id from staff where actor=$4) OR exists(select 1 from task t
 left join work_order w on w.id=t.work
 where (t.job=j.id OR w.job=j.id OR t.request=j.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`

export class DistrictRepository implements DistrictPort {
  constructor(private readonly db: DataSource) {}
  list(p: Parameters<DistrictPort['list']>[0]) {
    return this.db.query(
      `select ${COLS},${T('d', 'updated_at')} mark from district d
 WHERE ($1::timestamptz IS NULL OR d.updated_at>$1)
 AND ($2::timestamptz IS NULL OR (d.updated_at,d.id)>($2,$3::uuid))
 ORDER BY d.updated_at,d.id LIMIT $4`,
      [p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
  }
  async find(id: string) {
    return (await this.db.query(`select ${COLS} from district d where d.id=$1`, [id]))[0] ?? null
  }
  create(i: Parameters<DistrictPort['create']>[0]) {
    const scope = 'post_districts',
      v = i.value
    return stopping<CreateDistrictOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if ((await m.query(`select 1 from district where code=$1`, [v.code])).length > 0)
        throw stop('duplicate_code')
      const id = randomUUID()
      await m.query(`insert into district(id,code,name,boundary,active) values($1,$2,$3,$4::jsonb,$5)`, [
        id,
        v.code,
        v.name,
        JSON.stringify(v.boundary),
        v.active,
      ])
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,'district_create','district',$3,$4,null,$5,now())`,
        [
          randomUUID(),
          i.principal,
          id,
          JSON.stringify({ code: v.code, active: v.active }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: v.active ? 'active' : 'inactive',
        correlation: i.correlation,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  async eligible(
    district: string,
    job: string,
    p: Parameters<DistrictPort['eligible']>[2],
    self: string,
    r: JobReach,
  ) {
    const d = (await this.db.query(`select id,active from district where id=$1`, [district]))[0]
    const j = (
      await this.db.query(
        `select r.district from job j join request r on r.id=j.request where j.id=$5 AND ${JOB_REACH}`,
        [r.all, r.department, r.assigned, self, job],
      )
    )[0]
    if (!d || !j) return { outcome: 'not_found' as const }
    if (!j.district) return { outcome: 'no_district' as const }
    if (j.district !== district || !d.active) return { outcome: 'cross_district' as const }
    // Available, and able to field someone: a current member on a shift that covers now.
    const items = await this.db.query(
      `select t.id,t.name,t.skills,t.status,${T('t', 'updated_at')} mark from team t
 where t.district=$1 AND t.status='available'
 AND exists(select 1 from team_member tm join shift s on s.staff=tm.staff
   where tm.team=t.id AND tm.starts<=now() AND (tm.ends IS NULL OR tm.ends>now())
   AND s.state IN ('planned','active') AND s.starts<=now() AND s.ends>now())
 AND ($2::timestamptz IS NULL OR t.updated_at>$2)
 AND ($3::timestamptz IS NULL OR (t.updated_at,t.id)>($3,$4::uuid))
 ORDER BY t.updated_at,t.id LIMIT $5`,
      [district, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
    return { outcome: 'ok' as const, items }
  }
}
