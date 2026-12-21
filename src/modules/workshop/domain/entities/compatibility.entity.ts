import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { LookupEntity } from '../../../catalog/domain/entities/lookup.entity'
import { ProviderEntity } from './provider.entity'

/** Which supplier can serve which vehicle make, model and part category. Table `compatibility`. */
@Entity('compatibility')
@Index('ix_compatibility_provider', ['provider'])
@Index('ix_compatibility_make', ['make'])
@Index('ix_compatibility_model', ['model'])
@Index('ix_compatibility_category', ['category'])
export class CompatibilityEntity extends BaseEntity {
  @Column('uuid') provider!: string
  @ManyToOne(() => ProviderEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'provider' })
  providerRecord?: ProviderEntity
  @Column('uuid') make!: string
  @ManyToOne(() => LookupEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'make' })
  makeRecord?: LookupEntity
  @Column('uuid', { nullable: true }) model!: string | null
  @ManyToOne(() => LookupEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'model' })
  modelRecord?: LookupEntity | null
  @Column('uuid', { nullable: true }) category!: string | null
  @ManyToOne(() => LookupEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'category' })
  categoryRecord?: LookupEntity | null
  @Column('text', { nullable: true }) specification!: string | null
}
