import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { WorkOrderEntity } from '../../../jobs/domain/entities/work-order.entity'
import { RESERVATION_STATES, type ReservationState } from '../enums/reservation-state.enum'
import { ResourceEntity } from './resource.entity'

/** An exclusive time allocation of a resource for a work order. Table `reservation`. */
@Entity('reservation')
@Index('ix_reservation_work', ['work'])
@Index('ix_reservation_resource', ['resource'])
export class ReservationEntity extends BaseEntity {
  @Column('uuid') work!: string
  @ManyToOne(() => WorkOrderEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'work' })
  workRecord?: WorkOrderEntity
  @Column('uuid') resource!: string
  @ManyToOne(() => ResourceEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'resource' })
  resourceRecord?: ResourceEntity
  @Column('timestamptz') starts!: Date
  @Column('timestamptz') ends!: Date
  @Column('integer') priority!: number
  @Column({ type: 'text', enum: RESERVATION_STATES }) state!: ReservationState
}
