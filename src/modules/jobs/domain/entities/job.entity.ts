import { Column, Entity, Index, JoinColumn, ManyToOne, OneToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { JOB_STATES, type JobState } from '../enums/job-state.enum'
import { FeeOfferEntity } from './fee-offer.entity'
import { RequestEntity } from './request.entity'

/** The work commitment made when a request is confirmed. Table `job`. One per request. */
@Entity('job')
@Index('ix_job_vehicle', ['vehicle'])
@Index('ix_job_owner', ['owner'])
@Index('ix_job_coordinator', ['coordinator'])
@Index('ix_job_initial_offer', ['initial_offer'])
@Index('ix_job_custody', ['custody'])
export class JobEntity extends BaseEntity {
  @Column('text', { unique: true }) ref!: string
  @Column('uuid', { unique: true }) request!: string
  @OneToOne(() => RequestEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'request' })
  requestRecord?: RequestEntity
  /** vehicle.id, ON DELETE RESTRICT */
  @Column('uuid') vehicle!: string
  /** customer.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) owner!: string | null
  /** staff.id, ON DELETE RESTRICT */
  @Column('uuid') coordinator!: string
  @Column('uuid', { nullable: true }) initial_offer!: string | null
  @ManyToOne(() => FeeOfferEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'initial_offer' })
  initialOfferRecord?: FeeOfferEntity | null
  /** custody.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) custody!: string | null
  @Column({ type: 'text', enum: JOB_STATES }) state!: JobState
  @Column('timestamptz', { nullable: true }) closed_at!: Date | null
}
