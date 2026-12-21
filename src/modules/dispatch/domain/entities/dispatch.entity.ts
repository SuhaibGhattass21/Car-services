import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { JobEntity } from '../../../jobs/domain/entities/job.entity'
import { StaffEntity } from '../../../identity/domain/entities/staff.entity'
import { DISPATCH_STATES, type DispatchState } from '../enums/dispatch-state.enum'
import { DistrictEntity } from './district.entity'
import { FleetUnitEntity } from './fleet-unit.entity'
import { TeamEntity } from './team.entity'

/** One assignment of a team to a job, with the readiness it was checked against. Table `dispatch`. */
@Entity('dispatch')
@Index('ix_dispatch_job', ['job'])
@Index('ix_dispatch_team', ['team'])
@Index('ix_dispatch_district', ['district'])
@Index('ix_dispatch_engineer', ['engineer'])
@Index('ix_dispatch_technician', ['technician'])
@Index('ix_dispatch_driver', ['driver'])
@Index('ix_dispatch_unit', ['unit'])
@Index('ix_dispatch_tow_provider', ['tow_provider'])
export class DispatchEntity extends BaseEntity {
  @Column('uuid') job!: string
  @ManyToOne(() => JobEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'job' })
  jobRecord?: JobEntity
  @Column('uuid') team!: string
  @ManyToOne(() => TeamEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'team' })
  teamRecord?: TeamEntity
  @Column('uuid') district!: string
  @ManyToOne(() => DistrictEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'district' })
  districtRecord?: DistrictEntity
  @Column('uuid', { nullable: true }) engineer!: string | null
  @ManyToOne(() => StaffEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'engineer' })
  engineerRecord?: StaffEntity | null
  @Column('uuid', { nullable: true }) technician!: string | null
  @ManyToOne(() => StaffEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'technician' })
  technicianRecord?: StaffEntity | null
  @Column('uuid', { nullable: true }) driver!: string | null
  @ManyToOne(() => StaffEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'driver' })
  driverRecord?: StaffEntity | null
  @Column('uuid', { nullable: true }) unit!: string | null
  @ManyToOne(() => FleetUnitEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'unit' })
  unitRecord?: FleetUnitEntity | null
  /** provider.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) tow_provider!: string | null
  @Column('text') origin!: string
  @Column('text', { nullable: true }) destination!: string | null
  @Column('text', { nullable: true }) route!: string | null
  @Column('timestamptz', { nullable: true }) eta!: Date | null
  /** Equipment, supplies and qualification checks as they were when the dispatch was made. */
  @Column('jsonb') readiness!: unknown
  @Column('timestamptz') assigned!: Date
  @Column('timestamptz', { nullable: true }) accepted!: Date | null
  @Column('timestamptz', { nullable: true }) arrived!: Date | null
  @Column('timestamptz', { nullable: true }) finished!: Date | null
  @Column('text', { nullable: true }) reason!: string | null
  @Column({ type: 'text', enum: DISPATCH_STATES }) state!: DispatchState
}
