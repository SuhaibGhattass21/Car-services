import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { StaffEntity } from './staff.entity'
import { AssetEntity } from '../../../evidence/domain/entities/asset.entity'
import { TRAINING_CATEGORIES, type TrainingCategory } from '../enums/training-category.enum'
import { TRAINING_STATES, type TrainingState } from '../enums/training-state.enum'

/** An onboarding, training, certificate or qualification record. Table `training`. */
@Entity('training')
@Index('ix_training_staff', ['staff'])
@Index('ix_training_proof', ['proof'])
@Index('ix_training_verifier', ['verifier'])
export class TrainingEntity extends BaseEntity {
  @Column('uuid') staff!: string
  @ManyToOne(() => StaffEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'staff' })
  staffRecord?: StaffEntity
  @Column({ type: 'text', enum: TRAINING_CATEGORIES }) category!: TrainingCategory
  @Column('text') skill!: string
  @Column('text', { nullable: true }) trainer!: string | null
  @Column('timestamptz', { nullable: true }) completed!: Date | null
  @Column('timestamptz', { nullable: true }) expires!: Date | null
  @Column('uuid', { nullable: true }) proof!: string | null
  @ManyToOne(() => AssetEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'proof' })
  proofRecord?: AssetEntity | null
  @Column('uuid', { nullable: true }) verifier!: string | null
  @ManyToOne(() => StaffEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'verifier' })
  verifierRecord?: StaffEntity | null
  @Column({ type: 'text', enum: TRAINING_STATES }) state!: TrainingState
}
