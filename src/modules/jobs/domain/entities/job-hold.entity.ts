import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { JobEntity } from './job.entity'
import { RequestEntity } from './request.entity'
import { WorkOrderEntity } from './work-order.entity'

/** A reason work is paused, with the next action and who owns it. Table `job_hold`. */
@Entity('job_hold')
@Index('ix_job_hold_request', ['request'])
@Index('ix_job_hold_job', ['job'])
@Index('ix_job_hold_work', ['work'])
@Index('ix_job_hold_department', ['department'])
@Index('ix_job_hold_cleared_by', ['cleared_by'])
export class JobHoldEntity extends BaseEntity {
  @Column('uuid') request!: string
  @ManyToOne(() => RequestEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'request' })
  requestRecord?: RequestEntity
  @Column('uuid', { nullable: true }) job!: string | null
  @ManyToOne(() => JobEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'job' })
  jobRecord?: JobEntity | null
  @Column('uuid', { nullable: true }) work!: string | null
  @ManyToOne(() => WorkOrderEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'work' })
  workRecord?: WorkOrderEntity | null
  /** department.id, ON DELETE RESTRICT */
  @Column('uuid') department!: string
  @Column('text') reason!: string
  @Column('text') next_action!: string
  @Column('timestamptz') opened!: Date
  @Column('timestamptz', { nullable: true }) cleared!: Date | null
  /** staff.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) cleared_by!: string | null
}
