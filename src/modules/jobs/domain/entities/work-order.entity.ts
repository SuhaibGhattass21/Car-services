import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { WORK_ORDER_STATES, type WorkOrderState } from '../enums/work-order-state.enum'
import { JobEntity } from './job.entity'
import { RequestItemEntity } from './request-item.entity'

/** One unit of work on a job. Table `work_order`. */
@Entity('work_order')
@Index('ix_work_order_job', ['job'])
@Index('ix_work_order_item', ['item'])
@Index('ix_work_order_workshop', ['workshop'])
@Index('ix_work_order_correction_of', ['correction_of'])
@Index('ix_work_state', ['job', 'state'])
export class WorkOrderEntity extends BaseEntity {
  @Column('text', { unique: true }) ref!: string
  @Column('uuid') job!: string
  @ManyToOne(() => JobEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'job' })
  jobRecord?: JobEntity
  @Column('uuid') item!: string
  @ManyToOne(() => RequestItemEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'item' })
  itemRecord?: RequestItemEntity
  /** provider.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) workshop!: string | null
  @Column('uuid', { nullable: true }) correction_of!: string | null
  @ManyToOne(() => WorkOrderEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'correction_of' })
  correctionOfRecord?: WorkOrderEntity | null
  /** qc_report.id, unique, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true, unique: true }) failed_qc!: string | null
  @Column('text') scope!: string
  @Column('timestamptz', { nullable: true }) due!: Date | null
  @Column('text', { nullable: true }) notes!: string | null
  @Column({ type: 'text', enum: WORK_ORDER_STATES }) state!: WorkOrderState
}
