import { Check, Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { JobEntity } from '../../../jobs/domain/entities/job.entity'
import { DELAY_SOURCES, type DelaySource } from '../enums/delay-source.enum'
import { DispatchEntity } from './dispatch.entity'

/** A documented period when service was held up, and by whom. Table `delay`. */
@Entity('delay')
@Index('ix_delay_job', ['job'])
@Index('ix_delay_dispatch', ['dispatch'])
@Check('"ends" >= "starts"')
export class DelayEntity extends BaseEntity {
  @Column('uuid') job!: string
  @ManyToOne(() => JobEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'job' })
  jobRecord?: JobEntity
  @Column('uuid', { nullable: true }) dispatch!: string | null
  @ManyToOne(() => DispatchEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'dispatch' })
  dispatchRecord?: DispatchEntity | null
  @Column({ type: 'text', enum: DELAY_SOURCES }) source!: DelaySource
  @Column('timestamptz') starts!: Date
  @Column('timestamptz', { nullable: true }) ends!: Date | null
  @Column('text') reason!: string
}
