import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { StaffDirectory, StaffOutcome } from '../../application/ports/staff.port'
import type { Receipt } from '../../../../shared/receipt'
import type { Staff } from '../../domain/rules/staff.rules'
import { endAccess } from './end-access.repository'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'

const stop = (outcome: Exclude<StaffOutcome['outcome'], 'done' | 'replay'>) =>
  new Stop<StaffOutcome>({ outcome } as StaffOutcome)
const ts = (c: string) => `to_char(s.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `s.id,s.version,s.actor,s.employee_no,s.full_name,s.phone,s.contact,s.department,s.manager,
 s.job_title,s.employment,to_char(s.start_date,'YYYY-MM-DD') start_date,to_char(s.end_date,'YYYY-MM-DD') end_date,
 s.active,${ts('created_at')} created_at,${ts('updated_at')} updated_at`
// Optional columns are left out of the record when empty.
const shape = (r: Record<string, unknown> & { mark?: string }) => {
  for (const k of ['contact', 'manager', 'end_date']) if (r[k] === null) delete r[k]
  return r as unknown as Staff & { mark: string }
}
// A row is visible when the caller sees everyone, shares its department, or it is their own record.
const VISIBLE = `($1::boolean OR ($2::boolean AND s.department=(select department from staff where actor=$4))
 OR ($3::boolean AND s.actor=$4))`

export class PostgresStaff implements StaffDirectory {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<StaffDirectory['list']>[0],
    f: Parameters<StaffDirectory['list']>[1],
    self: string,
    v: Parameters<StaffDirectory['list']>[3],
  ) {
    const rows = await this.db.query(
      `select ${COLS},${ts('updated_at')} mark from staff s where ${VISIBLE}
 AND ($5::uuid IS NULL OR s.actor=$5) AND ($6::uuid IS NULL OR s.department=$6) AND ($7::uuid IS NULL OR s.manager=$7)
 AND ($8::timestamptz IS NULL OR s.updated_at>$8)
 AND ($9::timestamptz IS NULL OR (s.updated_at,s.id)>($9,$10::uuid))
 ORDER BY s.updated_at,s.id LIMIT $11`,
      [
        v.all,
        v.department,
        v.own,
        self,
        f.actor ?? null,
        f.department ?? null,
        f.manager ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, v: Parameters<StaffDirectory['find']>[2]) {
    const r = (
      await this.db.query(`select ${COLS} from staff s where s.id=$5 AND ${VISIBLE}`, [
        v.all,
        v.department,
        v.own,
        self,
        id,
      ])
    )[0]
    return r ? shape(r) : null
  }
  create(i: Parameters<StaffDirectory['create']>[0]) {
    return stopping<StaffOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, 'post_staff', i.key, i.requestHash, i.receipt)
      const v = i.value
      const p = (await m.query(`select kind,state from principal where id=$1 for share`, [v.actor]))[0]
      if (!p || !['staff', 'contractor'].includes(p.kind)) throw stop('unknown_actor')
      if ((v.employment === 'contractor') !== (p.kind === 'contractor')) throw stop('kind_mismatch')
      if (v.active && !['pending', 'active'].includes(p.state)) throw stop('identity_disabled')
      if (!(await m.query(`select 1 from department where id=$1 AND active`, [v.department]))[0])
        throw stop('unknown_department')
      if (v.manager && !(await m.query(`select 1 from staff where id=$1 AND active`, [v.manager]))[0])
        throw stop('unknown_manager')
      const ins = await m.query(
        `insert into staff(id,actor,employee_no,full_name,phone,contact,department,manager,job_title,employment,start_date,end_date,active)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) on conflict do nothing returning id`,
        [
          i.id,
          v.actor,
          v.employee_no,
          v.full_name,
          v.phone,
          v.contact ?? null,
          v.department,
          v.manager ?? null,
          v.job_title,
          v.employment,
          v.start_date,
          v.end_date ?? null,
          v.active,
        ],
      )
      // A taken identity or employee number rolls the key back too.
      if (ins.length === 0) throw stop('duplicate')
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'staff_create','staff',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.actor,
          i.id,
          JSON.stringify({
            employee_no: v.employee_no,
            department: v.department,
            employment: v.employment,
            active: v.active,
          }),
          i.correlation,
        ],
      )
      return { outcome: 'done', receipt: i.receipt }
    })
  }
  suspend(i: Parameters<StaffDirectory['suspend']>[0]) {
    return stopping<StaffOutcome>(this.db, async (m) => {
      const found = (await m.query(`select actor from staff where id=$1`, [i.id]))[0]
      if (!found) throw stop('not_found')
      // Same lock order as identity disable (identity first), so the two cannot deadlock.
      const p = (
        await m.query(`select id,state from principal where id=$1 for update`, [found.actor])
      )[0]
      const s = (await m.query(`select id,version,active from staff where id=$1 for update`, [i.id]))[0]
      if (!s || !p) throw stop('not_found')
      await claimKey<Receipt>(m, 'post_staff_id_suspend', i.key, i.requestHash, null)
      if (s.version !== i.version) throw stop('stale')
      if (found.actor === i.actor) throw stop('self_suspend')
      if (!s.active) throw stop('invalid_state')
      const [upd] = (await m.query(
        `update staff set active=false,updated_at=now(),version=version+1 where id=$1 returning version`,
        [i.id],
      )) as [{ version: number }[], number]
      if (['pending', 'active'].includes(p.state))
        await m.query(
          `update principal set state='suspended',updated_at=now(),version=version+1 where id=$1`,
          [p.id],
        )
      const ended = await endAccess(m, found.actor)
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,reason,correlation,occurred)
 values($1,$2,'staff_suspend','staff',$3,$4,$5,$6,$7,now())`,
        [
          randomUUID(),
          i.actor,
          i.id,
          JSON.stringify({ active: true }),
          JSON.stringify({
            active: false,
            roles_ended: ended.roles,
            sessions_revoked: ended.sessions,
            tasks_requeued: ended.tasks,
          }),
          i.reason,
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: i.id,
        version: upd[0].version,
        state: 'suspended',
        correlation: i.correlation,
      }
      await saveReceipt(m, 'post_staff_id_suspend', i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
