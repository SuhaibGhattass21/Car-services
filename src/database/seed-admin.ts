import { randomUUID } from 'node:crypto'
import type { Client } from 'pg'
import { MIN_PASSWORD, hashPassword } from '../modules/identity/domain/rules/credentials.rules'
import { OPERATIONS } from '../platform/operations'

export type AdminSeed = {
  login: string
  password: string
  phone: string
  name: string
  department?: string
  roleCode?: string
}

/** One-shot, operator-run. Creates the first Super Admin, its role, grants and department. Nothing secret is printed or logged. */
export async function seedAdmin(db: Client, i: AdminSeed) {
  const roleCode = i.roleCode ?? 'super_admin',
    department = i.department ?? 'administration'
  if (!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(i.login)) throw Error('ADMIN_LOGIN is invalid')
  if (i.password.length < MIN_PASSWORD) throw Error('ADMIN_PASSWORD is too short')
  if (!/^\+[1-9][0-9]{6,14}$/.test(i.phone)) throw Error('ADMIN_PHONE is invalid')
  if (!i.name.trim() || i.name.length > 200) throw Error('ADMIN_NAME is invalid')
  const hash = await hashPassword(i.password)
  await db.query('BEGIN')
  try {
    await db.query('select pg_advisory_xact_lock(2470382)')
    const live = await db.query(
      `select 1 from staff_role sr join role r ON r.id=sr.role join staff s ON s.id=sr.staff
 where r.code=$1 AND r.active AND s.active AND (sr.ends IS NULL OR sr.ends>now())`,
      [roleCode],
    )
    if (live.rowCount) throw Error('A Super Admin already exists. Use the admin operations instead')
    if ((await db.query('select 1 from principal where lower(login)=$1', [i.login])).rowCount)
      throw Error('That login is already taken')
    const dept =
      (await db.query('select id from department where code=$1', [department])).rows[0]?.id ??
      (
        await db.query(
          `insert into department(id,code,name_ar,name_en,active) values($1,$2,$2,'Administration',true) returning id`,
          [randomUUID(), department],
        )
      ).rows[0].id
    const role =
      (await db.query('select id from role where code=$1', [roleCode])).rows[0]?.id ??
      (
        await db.query(
          `insert into role(id,code,label,active) values($1,$2,'Super Admin',true) returning id`,
          [randomUUID(), roleCode],
        )
      ).rows[0].id
    await db.query('update role set active=true,updated_at=now(),version=version+1 where id=$1', [role])
    const have = new Set(
      (await db.query('select operation from grant_rule where role=$1 AND active', [role])).rows.map(
        (r) => r.operation,
      ),
    )
    for (const op of OPERATIONS)
      if (!have.has(op))
        await db.query(
          `insert into grant_rule(id,role,operation,scope,active) values($1,$2,$3,'organization',true)`,
          [randomUUID(), role, op],
        )
    const principal = randomUUID(),
      staff = randomUUID()
    await db.query(
      `insert into principal(id,kind,login,password_hash,state) values($1,'staff',$2,$3,'active')`,
      [principal, i.login, hash],
    )
    await db.query(
      `insert into staff(id,actor,employee_no,full_name,phone,department,job_title,employment,start_date,active)
 values($1,$2,$3,$4,$5,$6,'Super Admin','employee',(now() at time zone 'Africa/Cairo')::date,true)`,
      [staff, principal, 'SA-' + staff.slice(0, 8), i.name.trim(), i.phone, dept],
    )
    await db.query(
      `insert into staff_role(id,staff,role,starts) values($1,$2,$3,now()-interval '1 minute')`,
      [randomUUID(), staff, role],
    )
    await db.query(
      `insert into audit_event(id,actor,action,target_type,target,correlation,occurred)
 values($1,$2,'admin_seed','principal',$2,$3,now())`,
      [randomUUID(), principal, randomUUID()],
    )
    await db.query('COMMIT')
    return { principal, staff, role }
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {})
    throw e
  }
}
