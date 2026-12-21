import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { FLEET_EVENT_KINDS, type FleetEventKind } from '../enums/fleet-event-kind.enum'
import { FleetUnitEntity } from './fleet-unit.entity'

/** Fuel, maintenance, breakdown and renewal history of a fleet unit. Table `fleet_event`. */
@Entity('fleet_event')
@Index('ix_fleet_event_unit', ['unit'])
@Index('ix_fleet_event_expense', ['expense'])
export class FleetEventEntity extends BaseEntity {
  @Column('uuid') unit!: string
  @ManyToOne(() => FleetUnitEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'unit' })
  unitRecord?: FleetUnitEntity
  @Column({ type: 'text', enum: FLEET_EVENT_KINDS }) kind!: FleetEventKind
  @Column('timestamptz') occurred!: Date
  /** Odometer reading, never negative. */
  @Column('integer', { nullable: true }) meter!: number | null
  /** Fuel quantity, scale 4. */
  @Column('numeric', { precision: 16, scale: 4, nullable: true }) liters!: string | null
  @Column('timestamptz', { nullable: true }) next_due!: Date | null
  /** expense.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) expense!: string | null
  @Column('text', { nullable: true }) notes!: string | null
}
