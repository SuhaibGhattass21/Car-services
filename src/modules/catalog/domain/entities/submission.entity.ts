import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { TemplateEntity } from './template.entity'

/** One filled-in form, pinned to a template revision. Table `submission`. Other foreign keys point at other modules. */
@Entity('submission')
@Index('ix_submission_template', ['template'])
@Index('ix_submission_request', ['request'])
@Index('ix_submission_work', ['work'])
@Index('ix_submission_handover', ['handover'])
@Index('ix_submission_author', ['author'])
export class SubmissionEntity extends BaseEntity {
  @Column('uuid') template!: string
  @ManyToOne(() => TemplateEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'template' })
  templateRecord?: TemplateEntity
  /** request.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) request!: string | null
  /** work_order.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) work!: string | null
  /** handover.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) handover!: string | null
  /** principal.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) author!: string | null
  @Column('timestamptz') captured!: Date
}
