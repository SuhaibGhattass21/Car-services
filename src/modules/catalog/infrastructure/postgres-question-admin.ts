import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../identity/application/roles'
import { claimKey, Stop, stopping } from '../../identity/infrastructure/idempotent'
import type { QuestionOutcome, QuestionStore } from '../application/question-admin'

const stop = (outcome: Exclude<QuestionOutcome['outcome'], 'done' | 'replay'>) =>
  new Stop<QuestionOutcome>({ outcome } as QuestionOutcome)
const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `id,version,template,code,position,label_en,label_ar,kind,required,options,condition,critical,${T('created_at')} created_at,${T('updated_at')} updated_at`
const shape = (r: Record<string, unknown>) => {
  for (const k of ['options', 'condition']) if (r[k] === null) delete r[k]
  return r as never
}

export class PostgresQuestionAdmin implements QuestionStore {
  constructor(private readonly db: DataSource) {}
  async list(p: Parameters<QuestionStore['list']>[0], f: Parameters<QuestionStore['list']>[1]) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from question
 where ($1::uuid IS NULL OR template=$1)
 AND ($2::timestamptz IS NULL OR updated_at>$2)
 AND ($3::timestamptz IS NULL OR (updated_at,id)>($3,$4::uuid))
 ORDER BY updated_at,id LIMIT $5`,
      [f.template ?? null, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
    return rows.map(shape)
  }
  async find(id: string) {
    const r = (await this.db.query(`select ${COLS} from question where id=$1`, [id]))[0]
    return r ? shape(r) : null
  }
  create(i: Parameters<QuestionStore['create']>[0]) {
    return stopping<QuestionOutcome>(this.db, async (m) => {
      await claimKey<Receipt>(m, 'post_questions', i.key, i.requestHash, i.receipt)
      const v = i.value
      // Lock the template so a publish cannot slip in between the check and the insert.
      const t = (
        await m.query(`select kind,state from template where id=$1 for update`, [v.template])
      )[0]
      if (!t) throw stop('unknown_template')
      if (t.kind === 'workflow') throw stop('wrong_kind')
      if (t.state !== 'draft') throw stop('not_draft')
      if (
        (await m.query(`select 1 from question where template=$1 AND code=$2`, [v.template, v.code]))[0]
      )
        throw stop('duplicate_code')
      if (
        (
          await m.query(`select 1 from question where template=$1 AND position=$2`, [
            v.template,
            v.position,
          ])
        )[0]
      )
        throw stop('duplicate_position')
      if (v.condition) {
        // The condition may only look at an earlier question, so answers can be read top to bottom.
        const ref = (
          await m.query(`select kind,options,position from question where template=$1 AND code=$2`, [
            v.template,
            v.condition.question_code,
          ])
        )[0]
        if (!ref || ref.position >= v.position) throw stop('bad_condition')
        if (
          ref.kind === 'choice' &&
          v.condition.values?.some((x) => !(ref.options as string[]).includes(x))
        )
          throw stop('bad_condition')
      }
      await m.query(
        `insert into question(id,template,code,position,label_en,label_ar,kind,required,options,condition,critical)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11)`,
        [
          i.id,
          v.template,
          v.code,
          v.position,
          v.label_en,
          v.label_ar,
          v.kind,
          v.required,
          v.options ? JSON.stringify(v.options) : null,
          v.condition ? JSON.stringify(v.condition) : null,
          v.critical,
        ],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'question_create','question',$3,$4,$5,now())`,
        [randomUUID(), i.actor, i.id, JSON.stringify(v), i.correlation],
      )
      return { outcome: 'done', receipt: i.receipt }
    })
  }
}
