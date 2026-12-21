import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  CreateTeamMemberOutcome,
  CreateTeamMemberRefusal,
  TeamMemberPort,
} from '../../application/ports/team-member.port'

const T = (c: string) => `to_char(m.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `m.id,m.version,m.team,m.staff,${['starts', 'ends', 'created_at', 'updated_at'].map((c) => `${T(c)} ${c}`).join(',')}`
const stop = (outcome: CreateTeamMemberRefusal) =>
  new Stop<CreateTeamMemberOutcome>({ outcome } as CreateTeamMemberOutcome)
const shape = (r: Record<string, unknown>) => {
  if (r.ends === null) delete r.ends
  return r as never
}

export class TeamMemberRepository implements TeamMemberPort {
  constructor(private readonly db: DataSource) {}
  async list(p: Parameters<TeamMemberPort['list']>[0], f: Parameters<TeamMemberPort['list']>[1]) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from team_member m
 WHERE ($1::uuid IS NULL OR m.team=$1) AND ($2::uuid IS NULL OR m.staff=$2)
 AND ($3::timestamptz IS NULL OR m.updated_at>$3)
 AND ($4::timestamptz IS NULL OR (m.updated_at,m.id)>($4,$5::uuid))
 ORDER BY m.updated_at,m.id LIMIT $6`,
      [
        f.team ?? null,
        f.staff ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string) {
    const row = (await this.db.query(`select ${COLS} from team_member m where m.id=$1`, [id]))[0]
    return row ? shape(row) : null
  }
  create(i: Parameters<TeamMemberPort['create']>[0]) {
    const scope = 'post_team_members',
      v = i.value
    return stopping<CreateTeamMemberOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      // Lock the team so two memberships for it cannot be checked against each other at once.
      if ((await m.query(`select 1 from team where id=$1 for update`, [v.team])).length === 0)
        throw stop('invalid_team')
      if ((await m.query(`select 1 from staff where id=$1 AND active`, [v.staff])).length === 0)
        throw stop('invalid_staff')
      // Periods are half-open; an open end reaches forever.
      if (
        (
          await m.query(
            `select 1 from team_member where team=$1 AND staff=$2
 AND starts<coalesce($4::timestamptz,'infinity'::timestamptz) AND coalesce(ends,'infinity'::timestamptz)>$3::timestamptz limit 1`,
            [v.team, v.staff, v.starts, v.ends ?? null],
          )
        ).length > 0
      )
        throw stop('overlaps')
      const id = randomUUID()
      await m.query(`insert into team_member(id,team,staff,starts,ends) values($1,$2,$3,$4,$5)`, [
        id,
        v.team,
        v.staff,
        v.starts,
        v.ends ?? null,
      ])
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,'team_member_create','team_member',$3,$4,null,$5,now())`,
        [
          randomUUID(),
          i.principal,
          id,
          JSON.stringify({ team: v.team, staff: v.staff, starts: v.starts, ends: v.ends ?? null }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: v.ends ? 'ended' : 'current',
        correlation: i.correlation,
        related: [v.team, v.staff],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
