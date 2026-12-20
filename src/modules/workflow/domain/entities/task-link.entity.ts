import { Column, Entity, Index, JoinColumn, ManyToOne, Unique } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { TaskEntity } from './task.entity'

/** Ordering between two tasks. Table `task_link`. A task never links to itself (database check). */
@Entity('task_link')
@Unique(['predecessor', 'successor'])
@Index('ix_task_link_predecessor', ['predecessor'])
@Index('ix_task_link_successor', ['successor'])
@Index('ix_task_link_authorized_by', ['authorized_by'])
export class TaskLinkEntity extends BaseEntity {
  @Column('uuid') predecessor!: string
  @ManyToOne(() => TaskEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'predecessor' })
  predecessorTask?: TaskEntity
  @Column('uuid') successor!: string
  @ManyToOne(() => TaskEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'successor' })
  successorTask?: TaskEntity
  @Column({ type: 'text', enum: ['required', 'parallel'] }) mode!: 'required' | 'parallel'
  /** staff.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) authorized_by!: string | null
}
