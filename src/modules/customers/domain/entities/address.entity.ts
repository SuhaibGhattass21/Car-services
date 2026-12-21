import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { CustomerEntity } from './customer.entity'

/** A saved place of a customer. Table `address`. Archived rows are kept. */
@Entity('address')
@Index('ix_address_customer', ['customer'])
@Index('ix_address_live', ['customer'], { where: '"archived_at" IS NULL' })
export class AddressEntity extends BaseEntity {
  @Column('uuid') customer!: string
  @ManyToOne(() => CustomerEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'customer' })
  customerRecord?: CustomerEntity
  @Column('text') label!: string
  @Column('text') detail!: string
  @Column('text', { nullable: true }) contact!: string | null
  @Column('varchar', { length: 16, nullable: true }) phone!: string | null
  /** numeric comes back from the driver as a string. */
  @Column('numeric', { precision: 9, scale: 6, nullable: true }) lat!: string | null
  @Column('numeric', { precision: 9, scale: 6, nullable: true }) lon!: string | null
  @Column('boolean') preferred!: boolean
  @Column('timestamptz', { nullable: true }) archived_at!: Date | null
}
