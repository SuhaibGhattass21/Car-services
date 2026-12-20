import { Column, Entity, Index, JoinColumn, ManyToOne, Unique } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { PRICE_MODES, type PriceMode } from '../enums/price-mode.enum'
import { SERVICE_PRIORITIES, type ServicePriority } from '../enums/service-priority.enum'
import { LookupEntity } from './lookup.entity'
import { PolicyEntity } from './policy.entity'
import { TemplateEntity } from './template.entity'

/** An offered service revision. Table `service`. Only one revision per code is active (unique index `ux_active_service_code`). */
@Entity('service')
@Unique(['code', 'revision'])
@Index('ux_active_service_code', ['code'], { unique: true, where: '"active"' })
@Index('ix_service_category', ['category'])
@Index('ix_service_workflow', ['workflow'])
@Index('ix_service_intake', ['intake'])
@Index('ix_service_diagnosis', ['diagnosis'])
@Index('ix_service_qc', ['qc'])
@Index('ix_service_pricing', ['pricing'])
export class ServiceEntity extends BaseEntity {
  @Column('text') code!: string
  @Column('integer') revision!: number
  @Column('uuid') category!: string
  @ManyToOne(() => LookupEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'category' })
  categoryRecord?: LookupEntity
  @Column('text') name_en!: string
  @Column('text') name_ar!: string
  @Column('text') description_en!: string
  @Column('text') description_ar!: string
  @Column({ type: 'text', enum: SERVICE_PRIORITIES }) priority!: ServicePriority
  @Column('jsonb') methods!: string[]
  @Column({ type: 'text', enum: PRICE_MODES }) price_mode!: PriceMode
  /** bigint comes back from the driver as a string. */
  @Column('bigint', { nullable: true }) low!: string | null
  @Column('bigint', { nullable: true }) high!: string | null
  @Column('integer', { nullable: true }) minutes!: number | null
  @Column('uuid') workflow!: string
  @ManyToOne(() => TemplateEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'workflow' })
  workflowTemplate?: TemplateEntity
  @Column('uuid') intake!: string
  @ManyToOne(() => TemplateEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'intake' })
  intakeTemplate?: TemplateEntity
  @Column('uuid', { nullable: true }) diagnosis!: string | null
  @ManyToOne(() => TemplateEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'diagnosis' })
  diagnosisTemplate?: TemplateEntity | null
  @Column('uuid') qc!: string
  @ManyToOne(() => TemplateEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'qc' })
  qcTemplate?: TemplateEntity
  @Column('uuid') pricing!: string
  @ManyToOne(() => PolicyEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'pricing' })
  pricingPolicy?: PolicyEntity
  @Column('boolean') active!: boolean
}
