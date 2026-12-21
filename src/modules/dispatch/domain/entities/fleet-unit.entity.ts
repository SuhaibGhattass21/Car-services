import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { StaffEntity } from '../../../identity/domain/entities/staff.entity'
import { FLEET_UNIT_STATUSES, type FleetUnitStatus } from '../enums/fleet-unit-status.enum'
import { TeamEntity } from './team.entity'

/** A company vehicle used by field teams. Table `fleet_unit`. */
@Entity('fleet_unit')
@Index('ix_fleet_unit_team', ['team'])
@Index('ix_fleet_unit_driver', ['driver'])
export class FleetUnitEntity extends BaseEntity {
  @Column('text', { unique: true }) plate!: string
  @Column('text') kind!: string
  @Column('text') capacity!: string
  @Column('uuid', { nullable: true }) team!: string | null
  @ManyToOne(() => TeamEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'team' })
  teamRecord?: TeamEntity | null
  @Column('uuid', { nullable: true }) driver!: string | null
  @ManyToOne(() => StaffEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'driver' })
  driverRecord?: StaffEntity | null
  @Column('integer') odometer!: number
  @Column({ type: 'text', enum: FLEET_UNIT_STATUSES }) status!: FleetUnitStatus
}
