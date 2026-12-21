import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { VehicleEntity } from '../../../customers/domain/entities/vehicle.entity'
import { FleetUnitEntity } from '../../../dispatch/domain/entities/fleet-unit.entity'
import { StaffEntity } from '../../../identity/domain/entities/staff.entity'

/** The approved source and purpose of a position feed for one vehicle or unit. Table `location_authority`. */
@Entity('location_authority')
@Index('ix_location_authority_vehicle', ['vehicle'])
@Index('ix_location_authority_unit', ['unit'])
@Index('ix_location_authority_authorized_by', ['authorized_by'])
export class LocationAuthorityEntity extends BaseEntity {
  @Column('uuid', { nullable: true }) vehicle!: string | null
  @ManyToOne(() => VehicleEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'vehicle' })
  vehicleRecord?: VehicleEntity | null
  @Column('uuid', { nullable: true }) unit!: string | null
  @ManyToOne(() => FleetUnitEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'unit' })
  unitRecord?: FleetUnitEntity | null
  @Column('text') device!: string
  @Column('text') authority!: string
  @Column('uuid') authorized_by!: string
  @ManyToOne(() => StaffEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'authorized_by' })
  authorizedByRecord?: StaffEntity
  @Column('timestamptz') start_at!: Date
  @Column('timestamptz', { nullable: true }) end_at!: Date | null
}
