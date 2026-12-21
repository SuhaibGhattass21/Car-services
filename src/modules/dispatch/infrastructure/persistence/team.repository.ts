import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { TeamOutcome, TeamPort, TeamRefusal } from '../../application/ports/team.port'
import { LIVE_DISPATCH_STATES } from '../../domain/enums/dispatch-state.enum'

const T = (c: string) => `to_char(t.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `t.id,t.version,t.district,t.name,t.skills,t.status,${T('created_at')} created_at,${T('updated_at')} updated_at`
const stop = (outcome: TeamRefusal) => new Stop<TeamOutcome>({ outcome } as TeamOutcome)
/** A little slack for clocks that disagree. */
const SKEW_MS = 60_000
type Ctx = Parameters<TeamPort['create']>[0]

export class TeamRepository implements TeamPort {
  constructor(private readonly db: DataSource) {}
  list(p: Parameters<TeamPort['list']>[0], f: Parameters<TeamPort['list']>[1]) {
    return this.db.query(
      `select ${COLS},${T('updated_at')} mark from team t
 WHERE ($1::uuid IS NULL OR t.district=$1)
 AND ($2::timestamptz IS NULL OR t.updated_at>$2)
 AND ($3::timestamptz IS NULL OR (t.updated_at,t.id)>($3,$4::uuid))
 ORDER BY t.updated_at,t.id LIMIT $5`,
      [f.district ?? null, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
  }
  async find(id: string) {
    return (await this.db.query(`select ${COLS} from team t where t.id=$1`, [id]))[0] ?? null
  }
  /** Runs a change on one team: claims the key, locks the team and checks its version first. */
  private change(
    i: Pick<Ctx, 'principal' | 'key' | 'requestHash' | 'correlation'> & { id: string; version: number },
    scope: string,
    work: (
      m: EntityManager,
      team: { id: string; version: number; district: string; status: string },
    ) => Promise<Receipt>,
  ) {
    return stopping<TeamOutcome>(this.db, async (m) => {
      const team = (
        await m.query(`select id,version,district,status from team where id=$1 for update`, [i.id])
      )[0]
      if (!team) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (team.version !== i.version) throw stop('stale')
      const receipt = await work(m, team)
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  private audit(
    m: EntityManager,
    i: { principal: string; correlation: string },
    action: string,
    target: string,
    data: unknown,
    reason: string | null = null,
  ) {
    return m.query(
      `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,$3,'team',$4,$5,$6,$7,now())`,
      [randomUUID(), i.principal, action, target, JSON.stringify(data), reason, i.correlation],
    )
  }
  private async hasLiveDispatch(m: EntityManager, team: string) {
    return (
      (
        await m.query(`select 1 from dispatch where team=$1 AND state=any($2) limit 1`, [
          team,
          LIVE_DISPATCH_STATES,
        ])
      ).length > 0
    )
  }
  create(i: Parameters<TeamPort['create']>[0]) {
    const scope = 'post_teams',
      v = i.value
    return stopping<TeamOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      const d = (await m.query(`select active from district where id=$1 for share`, [v.district]))[0]
      if (!d || !d.active) throw stop('invalid_district')
      if (
        (
          await m.query(`select 1 from team where district=$1 AND lower(name)=lower($2)`, [
            v.district,
            v.name,
          ])
        ).length > 0
      )
        throw stop('duplicate_name')
      const id = randomUUID()
      await m.query(
        `insert into team(id,district,name,skills,status) values($1,$2,$3,$4::jsonb,'available')`,
        [id, v.district, v.name, JSON.stringify(v.skills)],
      )
      await this.audit(m, i, 'team_create', id, { district: v.district, name: v.name, skills: v.skills })
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'available',
        correlation: i.correlation,
        related: [v.district],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
  setAvailability(i: Parameters<TeamPort['setAvailability']>[0]) {
    const v = i.value
    return this.change(i, 'post_teams_id_availability', async (m, team) => {
      if (team.status === v.status) throw stop('unchanged')
      // Back to available only once nothing is outstanding.
      if (v.status === 'available' && (await this.hasLiveDispatch(m, team.id)))
        throw stop('live_dispatch')
      await m.query(`update team set status=$2,version=version+1,updated_at=now() where id=$1`, [
        team.id,
        v.status,
      ])
      await this.audit(
        m,
        i,
        'team_availability',
        team.id,
        { from: team.status, to: v.status },
        v.reason ?? null,
      )
      return { id: team.id, version: team.version + 1, state: v.status, correlation: i.correlation }
    })
  }
  setDistrict(i: Parameters<TeamPort['setDistrict']>[0]) {
    const v = i.value
    return this.change(i, 'post_teams_id_district', async (m, team) => {
      // A team is in one district at a time and the change takes effect now, so it cannot be dated ahead.
      if (Date.parse(v.starts) > Date.now() + SKEW_MS) throw stop('invalid_start')
      const d = (await m.query(`select active from district where id=$1 for share`, [v.district]))[0]
      if (!d || !d.active) throw stop('invalid_district')
      if (team.district === v.district) throw stop('unchanged')
      if (await this.hasLiveDispatch(m, team.id)) throw stop('live_dispatch')
      await m.query(`update team set district=$2,version=version+1,updated_at=now() where id=$1`, [
        team.id,
        v.district,
      ])
      await this.audit(m, i, 'team_district', team.id, {
        from: team.district,
        to: v.district,
        starts: v.starts,
      })
      return {
        id: team.id,
        version: team.version + 1,
        state: team.status,
        correlation: i.correlation,
        related: [v.district],
      }
    })
  }
  addMember(i: Parameters<TeamPort['addMember']>[0]) {
    const v = i.value
    return this.change(i, 'post_teams_id_members', async (m, team) => {
      const d = (await m.query(`select active from district where id=$1`, [team.district]))[0]
      if (!d?.active) throw stop('district_inactive')
      if ((await m.query(`select 1 from staff where id=$1 AND active`, [v.staff])).length === 0)
        throw stop('invalid_staff')
      // Half-open periods; an open end reaches forever. The same team is a duplicate, another team a clash.
      const clash = await m.query(
        `select team from team_member where staff=$1
 AND starts<coalesce($3::timestamptz,'infinity'::timestamptz) AND coalesce(ends,'infinity'::timestamptz)>$2::timestamptz`,
        [v.staff, v.starts, v.ends ?? null],
      )
      if (clash.some((r: { team: string }) => r.team === team.id)) throw stop('overlaps')
      if (clash.length > 0) throw stop('schedule_conflict')
      const id = randomUUID()
      await m.query(`insert into team_member(id,team,staff,starts,ends) values($1,$2,$3,$4,$5)`, [
        id,
        team.id,
        v.staff,
        v.starts,
        v.ends ?? null,
      ])
      // The team record moves too, so two edits to the roster cannot both rely on the same version.
      await m.query(`update team set version=version+1,updated_at=now() where id=$1`, [team.id])
      await this.audit(m, i, 'team_member_add', team.id, {
        staff: v.staff,
        starts: v.starts,
        ends: v.ends ?? null,
      })
      return {
        id,
        version: 1,
        state: v.ends ? 'ended' : 'current',
        correlation: i.correlation,
        related: [team.id, v.staff],
      }
    })
  }
}
