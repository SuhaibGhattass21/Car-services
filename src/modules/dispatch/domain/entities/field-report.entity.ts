import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { StaffEntity } from '../../../identity/domain/entities/staff.entity'
import { WorkOrderEntity } from '../../../jobs/domain/entities/work-order.entity'
import { FIELD_RECOMMENDATIONS, type FieldRecommendation } from '../enums/field-recommendation.enum'
import { DispatchEntity } from './dispatch.entity'

/** What the engineer or technician found at the roadside, and what they recommend. Table `field_report`. */
@Entity('field_report')
@Index('ix_field_report_dispatch', ['dispatch'])
@Index('ix_field_report_work', ['work'])
@Index('ix_field_report_author', ['author'])
export class FieldReportEntity extends BaseEntity {
  @Column('uuid') dispatch!: string
  @ManyToOne(() => DispatchEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'dispatch' })
  dispatchRecord?: DispatchEntity
  @Column('uuid') work!: string
  @ManyToOne(() => WorkOrderEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'work' })
  workRecord?: WorkOrderEntity
  @Column('uuid') author!: string
  @ManyToOne(() => StaffEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'author' })
  authorRecord?: StaffEntity
  @Column('text') symptoms!: string
  @Column('text') findings!: string
  @Column({ type: 'text', enum: FIELD_RECOMMENDATIONS }) recommendation!: FieldRecommendation
  @Column('text', { nullable: true }) risks!: string | null
  /** EGP minor units, never negative. */
  @Column('bigint', { nullable: true }) estimate!: string | null
  @Column('text', { nullable: true }) tests!: string | null
  @Column('timestamptz', { nullable: true }) completed!: Date | null
}
