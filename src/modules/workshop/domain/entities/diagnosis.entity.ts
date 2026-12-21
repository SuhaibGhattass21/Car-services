import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { SubmissionEntity } from '../../../catalog/domain/entities/submission.entity'
import { StaffEntity } from '../../../identity/domain/entities/staff.entity'
import { WorkOrderEntity } from '../../../jobs/domain/entities/work-order.entity'
import { DIAGNOSIS_STATES, type DiagnosisState } from '../enums/diagnosis-state.enum'
import { ProviderEntity } from './provider.entity'

/** Versioned findings before scope approval. Table `diagnosis`. */
@Entity('diagnosis')
@Index('ix_diagnosis_work', ['work'])
@Index('ix_diagnosis_workshop', ['workshop'])
@Index('ix_diagnosis_author', ['author'])
@Index('ix_diagnosis_form', ['form'])
export class DiagnosisEntity extends BaseEntity {
  @Column('uuid') work!: string
  @ManyToOne(() => WorkOrderEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'work' })
  workRecord?: WorkOrderEntity
  @Column('uuid', { nullable: true }) workshop!: string | null
  @ManyToOne(() => ProviderEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'workshop' })
  workshopRecord?: ProviderEntity | null
  @Column('uuid') author!: string
  @ManyToOne(() => StaffEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'author' })
  authorRecord?: StaffEntity
  @Column('uuid') form!: string
  @ManyToOne(() => SubmissionEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'form' })
  formRecord?: SubmissionEntity
  @Column('text') symptoms!: string
  @Column('text') findings!: string
  /** Ordered list of component codes. */
  @Column('jsonb') components!: string[]
  @Column('text') proposed!: string
  /** EGP minor units. bigint comes back from the driver as a string. */
  @Column('bigint') labor!: string
  @Column('text') severity!: string
  @Column('timestamptz') eta!: Date
  @Column('text', { nullable: true }) notes!: string | null
  @Column({ type: 'text', enum: DIAGNOSIS_STATES }) state!: DiagnosisState
}
