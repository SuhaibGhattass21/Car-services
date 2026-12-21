import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { StaffEntity } from './staff.entity'
import { LEAVE_STATES, type LeaveState } from '../enums/leave-state.enum'

/** A request for time off, decided by a reviewer. Table `leave_request`. */
@Entity('leave_request')
@Index('ix_leave_request_staff', ['staff'])
@Index('ix_leave_request_reviewer', ['reviewer'])
export class LeaveRequestEntity extends BaseEntity {
  @Column('uuid') staff!: string
  @ManyToOne(() => StaffEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'staff' })
  staffRecord?: StaffEntity
  @Column('timestamptz') starts!: Date
  @Column('timestamptz') ends!: Date
  @Column('text') category!: string
  @Column('text', { nullable: true }) reason!: string | null
  @Column('uuid', { nullable: true }) reviewer!: string | null
  @ManyToOne(() => StaffEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'reviewer' })
  reviewerRecord?: StaffEntity | null
  @Column({ type: 'text', enum: LEAVE_STATES }) state!: LeaveState
}
