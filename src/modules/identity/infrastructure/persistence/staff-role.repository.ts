import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import type { StaffRoleOutcome, StaffRoles } from '../../application/ports/staff-role.port'
import type { StaffRole } from '../../domain/rules/staff-role.rules'
import { claimKey, Stop, stopping } from '../../../../shared/idempotency'

const stamp = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `id,version,staff,role,${stamp('starts')} starts,${stamp('ends')} ends,${stamp('created_at')} created_at,${stamp('updated_at')} updated_at`
const clean = (r: Record<string, unknown>) => (r.ends === null ? { ...r, ends: undefined } : r)

export class PostgresStaffRoles implements StaffRoles {
  constructor(private readonly db: DataSource) {}
  async list(p: Parameters<StaffRoles['list']>[0]) {
    const rows = await this.db.query(
      `select ${COLS},${stamp('updated_at')} mark from staff_role
 where ($1::uuid IS NULL OR staff=$1) AND ($2::uuid IS NULL OR role=$2)
 AND ($3::timestamptz IS NULL OR updated_at>$3)
 AND ($4::timestamptz IS NULL OR (updated_at,id)>($4,$5::uuid))
 ORDER BY updated_at,id LIMIT $6`,
      [
        p.staff ?? null,
        p.role ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(clean)
  }
  async find(id: string): Promise<StaffRole | null> {
    const r = (await this.db.query(`select ${COLS} from staff_role where id=$1`, [id]))[0]
    return r ? (clean(r) as unknown as StaffRole) : null
  }
  create(i: Parameters<StaffRoles['create']>[0]) {
    const stop = (outcome: Exclude<StaffRoleOutcome['outcome'], 'done' | 'replay'>) =>
      new Stop<StaffRoleOutcome>({ outcome } as StaffRoleOutcome)
    return stopping<StaffRoleOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, 'post_staff_roles', i.key, i.requestHash, i.receipt)
      // The staff row lock serializes assignments for one person, so two requests cannot both pass the overlap check.
      const staff = (
        await m.query(`select id,actor,active,department from staff where id=$1 for update`, [
          i.value.staff,
        ])
      )[0]
      if (!staff) throw stop('unknown_staff')
      if (!staff.active) throw stop('staff_not_eligible')
      if (staff.actor === i.actor) throw stop('self_assignment')
      const role = (
        await m.query(`select id,active,department from role where id=$1`, [i.value.role])
      )[0]
      if (!role) throw stop('unknown_role')
      if (!role.active) throw stop('inactive_role')
      // A role tied to a department can only go to someone who works in that department.
      if (role.department && role.department !== staff.department) throw stop('department_mismatch')
      const clash = await m.query(
        `select 1 from staff_role where staff=$1 AND role=$2
 AND tstzrange(starts,ends,'[)') && tstzrange($3::timestamptz,$4::timestamptz,'[)') limit 1`,
        [i.value.staff, i.value.role, i.value.starts, i.value.ends ?? null],
      )
      if (clash[0]) throw stop('overlap')
      await m.query(`insert into staff_role(id,staff,role,starts,ends) values($1,$2,$3,$4,$5)`, [
        i.id,
        i.value.staff,
        i.value.role,
        i.value.starts,
        i.value.ends ?? null,
      ])
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'staff_role_create','staff_role',$3,$4,$5,now())`,
        [randomUUID(), i.actor, i.id, JSON.stringify(i.value), i.correlation],
      )
      return { outcome: 'done', receipt: i.receipt }
    })
  }
}
