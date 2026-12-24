import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { SurveyDone, SurveyPort } from '../../application/ports/survey.port'
import type { Survey } from '../../domain/rules/survey.rules'
import { JOB_RULE, reachArgs } from './qc-reach.repository'

const stop = (outcome: string) => new Stop<SurveyDone>({ outcome })
const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `v.id,v.version,v.job,v.score,v.comments,${T('v.invited')} invited,${T('v.responded')} responded,
 ${T('v.created_at')} created_at,${T('v.updated_at')} updated_at`
const REACH = `exists(select 1 from job j where j.id=v.job AND ${JOB_RULE})`
const shape = (x: Record<string, unknown>) => {
  for (const k of Object.keys(x)) if (x[k] === null) delete x[k]
  return x as unknown as Survey
}

export class SurveyRepository implements SurveyPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<SurveyPort['list']>[0],
    f: Parameters<SurveyPort['list']>[1],
    self: string,
    r: Parameters<SurveyPort['list']>[3],
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('v.updated_at')} mark from survey v where ${REACH}
 AND ($5::uuid IS NULL OR v.job=$5)
 AND ($6::timestamptz IS NULL OR v.updated_at>$6)
 AND ($7::timestamptz IS NULL OR (v.updated_at,v.id)>($7,$8::uuid))
 ORDER BY v.updated_at,v.id LIMIT $9`,
      [
        ...reachArgs(r, self),
        f.job ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map((x: Record<string, unknown>) => ({ ...shape(x), mark: x.mark as string }))
  }
  async find(id: string, self: string, r: Parameters<SurveyPort['find']>[2]) {
    const row = (
      await this.db.query(`select ${COLS} from survey v where v.id=$5 AND ${REACH}`, [
        ...reachArgs(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  respond(i: Parameters<SurveyPort['respond']>[0]) {
    const scope = 'post_surveys_id_respond'
    return stopping<SurveyDone>(this.db, async (m) => {
      // Only the owner of the job answers, and only once.
      const s = (
        await m.query(
          `select v.id,v.version,v.responded from survey v join job j on j.id=v.job join request r on r.id=j.request
 where v.id=$1 AND j.owner=(select c.id from customer c join principal x on x.id=c.actor where x.id=$2 AND x.state='active') for update of v`,
          [i.id, i.principal],
        )
      )[0]
      if (!s) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (s.responded) throw stop('already_answered')
      await m.query(
        `update survey set score=$2,comments=$3,responded=now(),version=version+1,updated_at=now() where id=$1`,
        [s.id, i.value.score, i.value.comments ?? null],
      )
      // The audit trail notes that an answer arrived, never its words.
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'survey_respond','survey',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.principal,
          s.id,
          JSON.stringify({ comments_given: !!i.value.comments }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: s.id,
        version: s.version + 1,
        state: 'responded',
        correlation: i.correlation,
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
