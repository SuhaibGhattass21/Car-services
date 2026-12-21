import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { CustomerEntity } from './customer.entity'

/** What a delegate may do on one request on the owner's behalf. Table `representative`. */
@Entity('representative')
@Index('ix_representative_owner', ['owner'])
@Index('ix_representative_request', ['request'])
@Index('ix_representative_delegate', ['delegate'])
export class RepresentativeEntity extends BaseEntity {
  @Column('uuid') owner!: string
  @ManyToOne(() => CustomerEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'owner' })
  ownerRecord?: CustomerEntity
  /** request.id, ON DELETE RESTRICT */
  @Column('uuid') request!: string
  @Column('text') name!: string
  @Column('varchar', { length: 16 }) phone!: string
  /** principal.id of the delegate once they sign in, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) delegate!: string | null
  @Column('boolean') can_request!: boolean
  @Column('boolean') pickup!: boolean
  @Column('boolean') collection!: boolean
  @Column('timestamptz') authorized_at!: Date
  @Column('timestamptz', { nullable: true }) revoked_at!: Date | null
}
