import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type { Outcome, Receipt, Roles } from '../application/roles'
import type { Role } from '../domain/role'

const stamp = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `id,version,code,department,label,active,${stamp('created_at')} created_at,${stamp('updated_at')} updated_at`
class Stop extends Error {
  constructor(readonly result: Outcome) {
    super('stop')
  }
}

export class PostgresRoles implements Roles {
  constructor(private readonly db: DataSource) {}
  list(p: Parameters<Roles['list']>[0]) {
    return this.db.query(
      `select ${COLS},${stamp('updated_at')} mark from role
 where ($1::uuid IS NULL OR department=$1)
 AND ($2::timestamptz IS NULL OR updated_at>$2)
 AND ($3::timestamptz IS NULL OR (updated_at,id)>($3,$4::uuid))
 ORDER BY updated_at,id LIMIT $5`,
      [
        p.department ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
  }
  async find(id: string): Promise<Role | null> {
    const r = (await this.db.query(`select ${COLS} from role where id=$1`, [id]))[0]
    if (!r) return null
    return { ...r, department: r.department ?? undefined }
  }
  /** Claims the key, or reports that it was used. A same-content replay returns the saved receipt. */
  private async claim(
    m: EntityManager,
    scope: string,
    key: string,
    hash: string,
    saved: Receipt | null,
  ) {
    const c = await m.query(
      `insert into dedup(id,scope,key,request_hash,result,expires)
 values($1,$2,$3,$4,$5::jsonb,now()+interval '24 hours') on conflict (scope,key) do nothing returning id`,
      [randomUUID(), scope, key, hash, saved ? JSON.stringify(saved) : null],
    )
    if (c.length > 0) return
    const prior = (
      await m.query(`select request_hash,result from dedup where scope=$1 AND key=$2`, [scope, key])
    )[0]
    if (prior?.request_hash === hash && prior.result)
      throw new Stop({ outcome: 'replay', receipt: prior.result as Receipt })
    throw new Stop({ outcome: 'conflict' })
  }
  private async run(work: (m: EntityManager) => Promise<Outcome>): Promise<Outcome> {
    try {
      return await this.db.transaction(work)
    } catch (e) {
      if (e instanceof Stop) return e.result
      throw e
    }
  }
  create(i: Parameters<Roles['create']>[0]) {
    return this.run(async (m) => {
      await this.claim(m, 'post_roles', i.key, i.requestHash, i.receipt)
      if (i.value.department) {
        const d = await m.query(`select 1 from department where id=$1`, [i.value.department])
        if (!d[0]) throw new Stop({ outcome: 'unknown_department' })
      }
      const ins = await m.query(
        `insert into role(id,code,department,label,active) values($1,$2,$3,$4,$5) on conflict (code) do nothing returning id`,
        [i.id, i.value.code, i.value.department ?? null, i.value.label, i.value.active],
      )
      // Stop rolls the key back too, so a refused request never spends it.
      if (ins.length === 0) throw new Stop({ outcome: 'duplicate' })
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'role_create','role',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.actor,
          i.id,
          JSON.stringify({
            code: i.value.code,
            department: i.value.department ?? null,
            active: i.value.active,
          }),
          i.correlation,
        ],
      )
      return { outcome: 'done', receipt: i.receipt }
    })
  }
  replaceGrants(i: Parameters<Roles['replaceGrants']>[0]) {
    return this.run(async (m) => {
      const role = (
        await m.query(`select id,version,active from role where id=$1 for update`, [i.role])
      )[0]
      if (!role) throw new Stop({ outcome: 'not_found' })
      // The receipt is only known after the write, so the saved outcome is filled in at the end.
      await this.claim(m, 'post_roles_id_permissions', i.key, i.requestHash, null)
      if (role.version !== i.version) throw new Stop({ outcome: 'stale' })
      const own = await m.query(
        `select id,operation,scope,active from grant_rule where role=$1 order by id`,
        [i.role],
      )
      const ownIds = new Set(own.map((g: { id: string }) => g.id))
      if (i.grants.some((g) => !ownIds.has(g))) throw new Stop({ outcome: 'foreign_grant' })
      const want = new Set(i.grants)
      const shape = (rows: { id: string; operation: string; scope: string; active: boolean }[]) =>
        rows.map((g) => ({ id: g.id, operation: g.operation, scope: g.scope }))
      const before = shape(own.filter((g: { active: boolean }) => g.active))
      await m.query(
        `update grant_rule set active=(id=ANY($2::uuid[])),updated_at=now(),version=version+1
 where role=$1 AND active IS DISTINCT FROM (id=ANY($2::uuid[]))`,
        [i.role, i.grants],
      )
      const after = shape(own.filter((g: { id: string }) => want.has(g.id)))
      const [bumped] = (await m.query(
        `update role set version=version+1,updated_at=now() where id=$1 returning version`,
        [i.role],
      )) as [{ version: number }[], number]
      // Everyone who holds the role must sign in again so their new access starts from a clean session.
      const holders = await m.query(
        `select distinct st.actor from staff_role sr join staff st ON st.id=sr.staff
 where sr.role=$1 AND sr.starts<=now() AND (sr.ends IS NULL OR sr.ends>now())`,
        [i.role],
      )
      const actors = holders.map((h: { actor: string }) => h.actor)
      const [revoked] = (await m.query(
        `update session_record set revoked_at=now(),updated_at=now(),version=version+1
 where actor=ANY($1::uuid[]) AND revoked_at IS NULL returning id`,
        [actors],
      )) as [{ id: string }[], number]
      await m.query(
        `update push_device set revoked_at=now(),updated_at=now(),version=version+1
 where actor=ANY($1::uuid[]) AND revoked_at IS NULL`,
        [actors],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,reason,correlation,occurred)
 values($1,$2,'role_permissions_replace','role',$3,$4,$5,$6,$7,now())`,
        [
          randomUUID(),
          i.actor,
          i.role,
          JSON.stringify({ grants: before }),
          JSON.stringify({ grants: after, sessions_revoked: revoked.length }),
          i.reason,
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: i.role,
        version: bumped[0].version,
        state: role.active ? 'active' : 'inactive',
        correlation: i.correlation,
        related: i.grants.length ? i.grants : undefined,
      }
      await m.query(`update dedup set result=$3::jsonb,updated_at=now() where scope=$1 AND key=$2`, [
        'post_roles_id_permissions',
        i.key,
        JSON.stringify(receipt),
      ])
      return { outcome: 'done', receipt }
    })
  }
}
