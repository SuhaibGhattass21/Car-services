import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { StaffEntity } from '../../../identity/domain/entities/staff.entity'
import { WorkOrderEntity } from '../../../jobs/domain/entities/work-order.entity'
import { ProviderEntity } from './provider.entity'

/** A restricted note from the workshop or technical side about a work order. Table `internal_feedback`. */
@Entity('internal_feedback')
@Index('ix_internal_feedback_work', ['work'])
@Index('ix_internal_feedback_workshop', ['workshop'])
@Index('ix_internal_feedback_author', ['author'])
export class InternalFeedbackEntity extends BaseEntity {
  @Column('uuid') work!: string
  @ManyToOne(() => WorkOrderEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'work' })
  workRecord?: WorkOrderEntity
  @Column('uuid') workshop!: string
  @ManyToOne(() => ProviderEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'workshop' })
  workshopRecord?: ProviderEntity
  @Column('uuid') author!: string
  @ManyToOne(() => StaffEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'author' })
  authorRecord?: StaffEntity
  @Column('text') findings!: string
  @Column('text', { nullable: true }) recommendations!: string | null
  @Column('timestamptz') recorded!: Date
}
