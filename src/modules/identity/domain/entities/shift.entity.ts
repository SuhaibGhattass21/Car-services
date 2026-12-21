import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { StaffEntity } from './staff.entity'
import { SHIFT_STATES, type ShiftState } from '../enums/shift-state.enum'

/** A planned working period for a staff member. Table `shift`. */
@Entity('shift')
@Index('ix_shift_staff', ['staff'])
export class ShiftEntity extends BaseEntity {
  @Column('uuid') staff!: string
  @ManyToOne(() => StaffEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'staff' })
  staffRecord?: StaffEntity
  @Column('timestamptz') starts!: Date
  @Column('timestamptz') ends!: Date
  @Column({ type: 'text', enum: SHIFT_STATES }) state!: ShiftState
}
