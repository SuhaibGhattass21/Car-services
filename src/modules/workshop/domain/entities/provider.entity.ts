import { Column, Entity } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { PROVIDER_KINDS, type ProviderKind } from '../enums/provider-kind.enum'

/** A workshop, supplier or tow operator, internal or external. External ones have no login. Table `provider`. */
@Entity('provider')
export class ProviderEntity extends BaseEntity {
  @Column('text') name!: string
  @Column({ type: 'text', enum: PROVIDER_KINDS }) kind!: ProviderKind
  @Column('boolean') internal!: boolean
  @Column('varchar', { length: 16 }) phone!: string
  @Column('text') address!: string
  @Column('numeric', { precision: 9, scale: 6, nullable: true }) lat!: string | null
  @Column('numeric', { precision: 9, scale: 6, nullable: true }) lon!: string | null
  @Column('jsonb') contacts!: unknown
  @Column('jsonb') capabilities!: unknown
  @Column('text', { nullable: true }) pricing!: string | null
  @Column('text', { nullable: true }) terms!: string | null
  /** The contract document, when there is one. */
  @Column('uuid', { nullable: true }) contract!: string | null
  @Column('text', { nullable: true }) availability!: string | null
  @Column('numeric', { precision: 16, scale: 4, nullable: true }) rating!: string | null
  @Column('boolean') active!: boolean
}
