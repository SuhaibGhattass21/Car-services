import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { DispatchEntity } from '../../../dispatch/domain/entities/dispatch.entity'
import { FeeOfferEntity } from '../../../jobs/domain/entities/fee-offer.entity'
import { JobEntity } from '../../../jobs/domain/entities/job.entity'
import { LEG_KINDS, type LegKind } from '../enums/leg-kind.enum'
import { LEG_MODES, type LegMode } from '../enums/leg-mode.enum'
import { LEG_STATES, type LegState } from '../enums/leg-state.enum'
import { CustodyEntity } from './custody.entity'
import { HandoverEntity } from './handover.entity'

/** One pickup, transfer or delivery movement of the vehicle. Table `leg`. */
@Entity('leg')
@Index('ix_leg_job', ['job'])
@Index('ix_leg_custody', ['custody'])
@Index('ix_leg_dispatch', ['dispatch'])
@Index('ix_leg_offer', ['offer'])
@Index('ix_leg_departure', ['departure'])
@Index('ix_leg_arrival', ['arrival'])
export class LegEntity extends BaseEntity {
  @Column('uuid') job!: string
  @ManyToOne(() => JobEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'job' })
  jobRecord?: JobEntity
  @Column('uuid') custody!: string
  @ManyToOne(() => CustodyEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'custody' })
  custodyRecord?: CustodyEntity
  @Column('uuid', { nullable: true }) dispatch!: string | null
  @ManyToOne(() => DispatchEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'dispatch' })
  dispatchRecord?: DispatchEntity | null
  @Column({ type: 'text', enum: LEG_KINDS }) kind!: LegKind
  @Column({ type: 'text', enum: LEG_MODES }) mode!: LegMode
  @Column('text') origin!: string
  @Column('text') destination!: string
  /** The fee offer that authorizes the movement's charges. */
  @Column('uuid', { nullable: true }) offer!: string | null
  @ManyToOne(() => FeeOfferEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'offer' })
  offerRecord?: FeeOfferEntity | null
  /** The handover that starts the movement. */
  @Column('uuid', { nullable: true }) departure!: string | null
  @ManyToOne(() => HandoverEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'departure' })
  departureRecord?: HandoverEntity | null
  /** The handover that ends the movement. */
  @Column('uuid', { nullable: true }) arrival!: string | null
  @ManyToOne(() => HandoverEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'arrival' })
  arrivalRecord?: HandoverEntity | null
  @Column('timestamptz') planned!: Date
  @Column('timestamptz', { nullable: true }) started!: Date | null
  @Column('timestamptz', { nullable: true }) finished!: Date | null
  @Column({ type: 'text', enum: LEG_STATES }) state!: LegState
}
