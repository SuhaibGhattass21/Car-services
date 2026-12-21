import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { APPOINTMENT_CAPACITIES, type AppointmentCapacity } from '../enums/appointment-capacity.enum'
import { APPOINTMENT_METHODS, type AppointmentMethod } from '../enums/appointment-method.enum'
import { APPOINTMENT_STATES, type AppointmentState } from '../enums/appointment-state.enum'
import { RequestEntity } from './request.entity'

/** A visit booked for a request. Table `appointment`. */
@Entity('appointment')
@Index('ix_appointment_request', ['request'])
@Index('ix_appointment_assigned', ['assigned'])
export class AppointmentEntity extends BaseEntity {
  @Column('uuid') request!: string
  @ManyToOne(() => RequestEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'request' })
  requestRecord?: RequestEntity
  @Column({ type: 'text', enum: APPOINTMENT_METHODS }) method!: AppointmentMethod
  @Column('timestamptz') requested!: Date
  @Column('timestamptz', { nullable: true }) confirmed!: Date | null
  @Column('text') location!: string
  /** staff.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) assigned!: string | null
  @Column({ type: 'text', enum: APPOINTMENT_CAPACITIES }) capacity!: AppointmentCapacity
  @Column('text', { nullable: true }) reason!: string | null
  @Column({ type: 'text', enum: APPOINTMENT_STATES }) state!: AppointmentState
}
