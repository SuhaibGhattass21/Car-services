import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { LookupEntity } from './lookup.entity'
import { ServiceEntity } from './service.entity'

/** Which vehicles a service is offered to. Table `eligibility`. */
@Entity('eligibility')
@Index('ix_eligibility_service', ['service'])
@Index('ix_eligibility_make', ['make'])
@Index('ix_eligibility_model', ['model'])
export class EligibilityEntity extends BaseEntity {
  @Column('uuid') service!: string
  @ManyToOne(() => ServiceEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'service' })
  serviceRecord?: ServiceEntity
  @Column('uuid') make!: string
  @ManyToOne(() => LookupEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'make' })
  makeRecord?: LookupEntity
  @Column('uuid', { nullable: true }) model!: string | null
  @ManyToOne(() => LookupEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'model' })
  modelRecord?: LookupEntity | null
  @Column('integer', { nullable: true }) from_year!: number | null
  @Column('integer', { nullable: true }) to_year!: number | null
}
