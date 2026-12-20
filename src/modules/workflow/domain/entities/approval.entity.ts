import { Column, Entity, Index, Unique } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { CAPACITIES, type Capacity } from '../enums/capacity.enum'

/** One immutable vote on a revision of a record. Table `approval`. */
@Entity('approval')
@Unique(['target_type', 'target', 'revision', 'action', 'voter'])
@Index('ix_approval_department', ['department'])
@Index('ix_approval_voter', ['voter'])
export class ApprovalEntity extends BaseEntity {
  @Column('text') target_type!: string
  @Column('uuid') target!: string
  @Column('integer') revision!: number
  @Column('text') action!: string
  /** department.id, ON DELETE RESTRICT */
  @Column('uuid') department!: string
  /** staff.id, ON DELETE RESTRICT */
  @Column('uuid') voter!: string
  @Column({ type: 'text', enum: CAPACITIES }) capacity!: Capacity
  @Column({ type: 'text', enum: ['approve', 'reject'] }) decision!: 'approve' | 'reject'
  @Column('text', { nullable: true }) reason!: string | null
  @Column('timestamptz') voted_at!: Date
}
