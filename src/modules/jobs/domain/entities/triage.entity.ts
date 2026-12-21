import { Column, Entity, Index, JoinColumn, OneToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { TRIAGE_ANSWERS, type TriageAnswer } from '../enums/triage-answer.enum'
import { TRIAGE_PREFERENCES, type TriagePreference } from '../enums/triage-preference.enum'
import { TRIAGE_VERIFICATIONS, type TriageVerification } from '../enums/triage-verification.enum'
import { RequestEntity } from './request.entity'

/** The safety questions answered at intake. Table `triage`. One per request. */
@Entity('triage')
@Index('ix_triage_verifier', ['verifier'])
export class TriageEntity extends BaseEntity {
  @Column('uuid', { unique: true }) request!: string
  @OneToOne(() => RequestEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'request' })
  requestRecord?: RequestEntity
  @Column({ type: 'text', enum: TRIAGE_ANSWERS }) starts!: TriageAnswer
  @Column({ type: 'text', enum: TRIAGE_ANSWERS }) smoke!: TriageAnswer
  @Column({ type: 'text', enum: TRIAGE_ANSWERS }) leak!: TriageAnswer
  @Column({ type: 'text', enum: TRIAGE_ANSWERS }) hot!: TriageAnswer
  @Column({ type: 'text', enum: TRIAGE_ANSWERS }) fuel_smell!: TriageAnswer
  @Column({ type: 'text', enum: TRIAGE_ANSWERS }) road_hazard!: TriageAnswer
  @Column({ type: 'text', enum: TRIAGE_PREFERENCES }) preference!: TriagePreference
  @Column('text', { nullable: true }) notes!: string | null
  @Column({ type: 'text', enum: TRIAGE_VERIFICATIONS }) verification!: TriageVerification
  /** staff.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) verifier!: string | null
  @Column('timestamptz', { nullable: true }) verified_at!: Date | null
}
