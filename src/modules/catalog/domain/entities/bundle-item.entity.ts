import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { LookupEntity } from './lookup.entity'
import { ServiceEntity } from './service.entity'

/** Puts a service in a bundle (a lookup of family `bundle`). Table `bundle_item`. */
@Entity('bundle_item')
@Index('ix_bundle_item_bundle', ['bundle'])
@Index('ix_bundle_item_service', ['service'])
export class BundleItemEntity extends BaseEntity {
  @Column('uuid') bundle!: string
  @ManyToOne(() => LookupEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'bundle' })
  bundleRecord?: LookupEntity
  @Column('uuid') service!: string
  @ManyToOne(() => ServiceEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'service' })
  serviceRecord?: ServiceEntity
}
