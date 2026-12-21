import { Check, Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { JobEntity } from '../../../jobs/domain/entities/job.entity'
import { StaffEntity } from '../../../identity/domain/entities/staff.entity'
import { HANDOVER_KINDS, type HandoverKind } from '../enums/handover-kind.enum'
import { HANDOVER_STATES, type HandoverState } from '../enums/handover-state.enum'
import { CustodyEntity } from './custody.entity'

/** A transfer of the vehicle between two parties, with fresh location evidence. Table `handover`. */
@Entity('handover')
@Index('ix_handover_custody', ['custody'])
@Index('ix_handover_job', ['job'])
@Index('ix_handover_verifier', ['verifier'])
@Index('ix_handover_exception', ['exception'])
@Check('"fuel_pct" BETWEEN 0 AND 100')
@Check('("lat" IS NULL) = ("lon" IS NULL)')
export class HandoverEntity extends BaseEntity {
  @Column('uuid') custody!: string
  @ManyToOne(() => CustodyEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'custody' })
  custodyRecord?: CustodyEntity
  @Column('uuid') job!: string
  @ManyToOne(() => JobEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'job' })
  jobRecord?: JobEntity
  @Column({ type: 'text', enum: HANDOVER_KINDS }) kind!: HandoverKind
  @Column('text') from_party!: string
  @Column('text') to_party!: string
  @Column('text') location!: string
  @Column('timestamptz') captured!: Date
  /** WGS84 degrees, -90 to 90. Comes back from the driver as a string. */
  @Column('numeric', { precision: 9, scale: 6, nullable: true }) lat!: string | null
  /** WGS84 degrees, -180 to 180. */
  @Column('numeric', { precision: 9, scale: 6, nullable: true }) lon!: string | null
  /** When the fresh location pin was taken. */
  @Column('timestamptz', { nullable: true }) pin_at!: Date | null
  @Column('integer', { nullable: true }) mileage!: number | null
  @Column('integer', { nullable: true }) fuel_pct!: number | null
  @Column('text', { nullable: true }) exterior!: string | null
  @Column('text', { nullable: true }) interior!: string | null
  @Column('text', { nullable: true }) damage!: string | null
  @Column('text', { nullable: true }) belongings!: string | null
  @Column('text', { nullable: true }) keys!: string | null
  @Column('text', { nullable: true }) note!: string | null
  @Column('uuid', { nullable: true }) verifier!: string | null
  @ManyToOne(() => StaffEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'verifier' })
  verifierRecord?: StaffEntity | null
  @Column('timestamptz', { nullable: true }) verified_at!: Date | null
  /** Hash of the immutable authorized content, set when the packet is sealed. */
  @Column('text', { nullable: true }) digest!: string | null
  /** exception_record.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) exception!: string | null
  @Column({ type: 'text', enum: HANDOVER_STATES }) state!: HandoverState
}
