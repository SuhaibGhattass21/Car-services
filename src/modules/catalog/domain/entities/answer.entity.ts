import { Column, Entity, Index, JoinColumn, ManyToOne, Unique } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { ANSWER_STATUSES, type AnswerStatus } from '../enums/answer-status.enum'
import { QuestionEntity } from './question.entity'
import { SubmissionEntity } from './submission.entity'

/** The answer to one question in a submission, including "unknown" and "not applicable". Table `answer`. */
@Entity('answer')
@Unique(['submission', 'question'])
@Index('ix_answer_submission', ['submission'])
@Index('ix_answer_question', ['question'])
export class AnswerEntity extends BaseEntity {
  @Column('uuid') submission!: string
  @ManyToOne(() => SubmissionEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'submission' })
  submissionRecord?: SubmissionEntity
  @Column('uuid') question!: string
  @ManyToOne(() => QuestionEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'question' })
  questionRecord?: QuestionEntity
  @Column({ type: 'text', enum: ANSWER_STATUSES }) status!: AnswerStatus
  @Column('jsonb', { nullable: true }) value!: unknown
  @Column('text', { nullable: true }) note!: string | null
}
