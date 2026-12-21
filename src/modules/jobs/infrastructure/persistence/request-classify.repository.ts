import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  RequestClassifyPort,
  ClassifyRequestOutcome,
  ClassifyRequestRefusal,
} from '../../application/ports/classify-request.port'

const stop = (outcome: ClassifyRequestRefusal) =>
  new Stop<ClassifyRequestOutcome>({ outcome } as ClassifyRequestOutcome)
// $1 all, $2 department, $3 assigned, $4 caller's principal.
const REACH = `($1::boolean OR r.creator=$4
 OR exists(select 1 from job c where c.request=r.id AND c.coordinator=(select id from staff where actor=$4))
 OR exists(select 1 from task t
 left join job j on j.id=t.job left join work_order w on w.id=t.work left join job jw on jw.id=w.job
 where r.id IN (t.request,j.request,jw.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`

export class RequestClassifyRepository implements RequestClassifyPort {
  constructor(private readonly db: DataSource) {}
  classify(i: Parameters<RequestClassifyPort['classify']>[0]) {
    const scope = 'post_requests_id_classify',
      v = i.value
    return stopping<ClassifyRequestOutcome>(this.db, async (m) => {
      const r = (
        await m.query(
          `select r.id,r.version,r.state,r.priority from request r where r.id=$5 AND ${REACH} for update of r`,
          [i.reach.all, i.reach.department, i.reach.assigned, i.principal, i.request],
        )
      )[0]
      if (!r) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (r.version !== i.version) throw stop('stale')
      if (r.state !== 'submitted') throw stop('wrong_state')
      if ((await m.query(`select 1 from district where id=$1 AND active`, [v.district])).length === 0)
        throw stop('invalid_district')
      const services = await m.query(
        `select id from service where id=any($1::uuid[]) AND active AND priority IN ($2,'either')`,
        [v.service_ids, r.priority],
      )
      if (services.length !== v.service_ids.length) throw stop('invalid_service')
      // Items are append-only. The selection may add services but never drops one already on the request.
      const dropped = await m.query(
        `select 1 from request_item where request=$1 AND service<>all($2::uuid[]) limit 1`,
        [r.id, v.service_ids],
      )
      if (dropped.length > 0) throw stop('services_missing')
      // The task goes to a role that may decide the request next. Lowest code first, so it is stable.
      const reviewer = (
        await m.query(
          `select ro.id,ro.department from role ro
 where ro.active AND ro.department IS NOT NULL
 AND exists(select 1 from grant_rule g where g.role=ro.id AND g.active AND g.operation='post_requests_id_decide')
 order by ro.code limit 1`,
        )
      )[0]
      if (!reviewer) throw stop('no_reviewer')
      const next = r.version + 1
      await m.query(
        `update request set state='review',district=$2,hazard=$3,version=$4,updated_at=now() where id=$1`,
        [r.id, v.district, v.hazard, next],
      )
      for (const s of v.service_ids)
        await m.query(
          `insert into request_item(id,request,service)
 select $1::uuid,$2::uuid,$3::uuid where not exists(select 1 from request_item where request=$2 AND service=$3)`,
          [randomUUID(), r.id, s],
        )
      const task = randomUUID()
      await m.query(
        `insert into task(id,department,role,request,kind,target_type,target,state)
 values($1,$2,$3,$4,'request_review','request',$4,'queued')`,
        [task, reviewer.department, reviewer.id, r.id],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,reason,correlation,occurred)
 values($1,$2,'request_classify','request',$3,$4,$5,$6,$7,now())`,
        [
          randomUUID(),
          i.principal,
          r.id,
          JSON.stringify({ state: r.state }),
          JSON.stringify({
            state: 'review',
            district: v.district,
            hazard: v.hazard,
            services: v.service_ids,
            task,
          }),
          v.note,
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: r.id,
        version: next,
        state: 'review',
        correlation: i.correlation,
        related: [task],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
