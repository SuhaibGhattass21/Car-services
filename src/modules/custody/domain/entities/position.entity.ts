import { Column, Entity, Index, JoinColumn, ManyToOne, Unique } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { TrackingEntity } from './tracking.entity'

/** One time-stamped GPS reading of a tracking session. Table `position`. */
@Entity('position')
@Index('ix_position_tracking', ['tracking'])
@Unique(['tracking', 'event_key'])
export class PositionEntity extends BaseEntity {
  @Column('uuid') tracking!: string
  @ManyToOne(() => TrackingEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tracking' })
  trackingRecord?: TrackingEntity
  @Column('text') event_key!: string
  @Column('timestamptz') captured!: Date
  @Column('timestamptz') received!: Date
  @Column('numeric', { precision: 9, scale: 6 }) lat!: string
  @Column('numeric', { precision: 9, scale: 6 }) lon!: string
  @Column('numeric', { precision: 16, scale: 4, nullable: true }) accuracy_m!: string | null
  @Column('text') source!: string
}
