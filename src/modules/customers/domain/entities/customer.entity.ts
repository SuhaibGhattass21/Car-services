import { Column, Entity } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { CUSTOMER_SOURCES, type CustomerSource } from '../enums/customer-source.enum'

/** A customer profile. Table `customer`. One per sign-in identity (`actor` is unique). */
@Entity('customer')
export class CustomerEntity extends BaseEntity {
  /** principal.id, unique, ON DELETE RESTRICT */
  @Column('uuid', { unique: true }) actor!: string
  @Column('text') full_name!: string
  @Column({ type: 'text', enum: CUSTOMER_SOURCES }) source!: CustomerSource
  @Column('timestamptz') registered_at!: Date
}
