import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { VehicleEntity } from '../../../customers/domain/entities/vehicle.entity'
import { FleetUnitEntity } from '../../../dispatch/domain/entities/fleet-unit.entity'
import { JobEntity } from '../../../jobs/domain/entities/job.entity'
import { TRACKING_STATES, type TrackingState } from '../enums/tracking-state.enum'
import { LocationAuthorityEntity } from './location-authority.entity'

/** A session that ties one GPS device to a unit or a customer vehicle. Table `tracking`. */
@Entity('tracking')
@Index('ix_tracking_job', ['job'])
@Index('ix_tracking_vehicle', ['vehicle'])
@Index('ix_tracking_unit', ['unit'])
@Index('ix_tracking_authority', ['authority'])
export class TrackingEntity extends BaseEntity {
  @Column('uuid', { nullable: true }) job!: string | null
  @ManyToOne(() => JobEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'job' })
  jobRecord?: JobEntity | null
  @Column('uuid', { nullable: true }) vehicle!: string | null
  @ManyToOne(() => VehicleEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'vehicle' })
  vehicleRecord?: VehicleEntity | null
  @Column('uuid', { nullable: true }) unit!: string | null
  @ManyToOne(() => FleetUnitEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'unit' })
  unitRecord?: FleetUnitEntity | null
  @Column('text') device!: string
  @Column('uuid') authority!: string
  @ManyToOne(() => LocationAuthorityEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'authority' })
  authorityRecord?: LocationAuthorityEntity
  @Column('timestamptz') starts!: Date
  @Column('timestamptz', { nullable: true }) ends!: Date | null
  @Column({ type: 'text', enum: TRACKING_STATES }) state!: TrackingState
}
