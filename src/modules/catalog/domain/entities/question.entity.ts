import { Column, Entity, Index, JoinColumn, ManyToOne, Unique } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { QUESTION_KINDS, type QuestionKind } from '../enums/question-kind.enum'
import { TemplateEntity } from './template.entity'

/** A typed field or checklist criterion of a form template. Table `question`. */
@Entity('question')
@Unique(['template', 'code'])
@Index('ix_question_template', ['template'])
export class QuestionEntity extends BaseEntity {
  @Column('uuid') template!: string
  @ManyToOne(() => TemplateEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'template' })
  templateRecord?: TemplateEntity
  @Column('text') code!: string
  @Column('integer') position!: number
  @Column('text') label_en!: string
  @Column('text') label_ar!: string
  @Column({ type: 'text', enum: QUESTION_KINDS }) kind!: QuestionKind
  @Column('boolean') required!: boolean
  @Column('jsonb', { nullable: true }) options!: unknown
  @Column('jsonb', { nullable: true }) condition!: unknown
  @Column('boolean') critical!: boolean
}
