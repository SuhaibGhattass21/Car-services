import { Column, Entity, Index } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { TASK_STATES, type TaskState } from '../enums/task-state.enum'

/** A unit of work queued for a department role. Table `task`. Foreign keys point at other modules' tables. */
@Entity('task')
@Index('ix_task_department', ['department'])
@Index('ix_task_role', ['role'])
@Index('ix_task_request', ['request'])
@Index('ix_task_job', ['job'])
@Index('ix_task_work', ['work'])
@Index('ix_task_owner', ['owner'])
@Index('ix_queue', ['department', 'state', 'due'])
export class TaskEntity extends BaseEntity {
  /** department.id, ON DELETE RESTRICT */
  @Column('uuid') department!: string
  /** role.id, ON DELETE RESTRICT */
  @Column('uuid') role!: string
  /** request.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) request!: string | null
  /** job.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) job!: string | null
  /** work_order.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) work!: string | null
  @Column('text') kind!: string
  @Column('text') target_type!: string
  @Column('uuid') target!: string
  /** staff.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) owner!: string | null
  @Column('timestamptz', { nullable: true }) claimed!: Date | null
  @Column('timestamptz', { nullable: true }) due!: Date | null
  @Column('timestamptz', { nullable: true }) finished!: Date | null
  @Column({ type: 'text', enum: TASK_STATES }) state!: TaskState
}
