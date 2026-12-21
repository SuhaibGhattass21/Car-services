import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { ShiftEntity } from './shift.entity'
import { StaffEntity } from './staff.entity'
import { ATTENDANCE_STATES, type AttendanceState } from '../enums/attendance-state.enum'

/** Check-in and check-out against a shift, reviewed by a manager. Table `attendance`. */
@Entity('attendance')
@Index('ix_attendance_shift', ['shift'])
@Index('ix_attendance_reviewer', ['reviewer'])
export class AttendanceEntity extends BaseEntity {
  @Column('uuid') shift!: string
  @ManyToOne(() => ShiftEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'shift' })
  shiftRecord?: ShiftEntity
  @Column('timestamptz') check_in!: Date
  @Column('timestamptz', { nullable: true }) check_out!: Date | null
  @Column('uuid', { nullable: true }) reviewer!: string | null
  @ManyToOne(() => StaffEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'reviewer' })
  reviewerRecord?: StaffEntity | null
  @Column({ type: 'text', enum: ATTENDANCE_STATES }) state!: AttendanceState
}
