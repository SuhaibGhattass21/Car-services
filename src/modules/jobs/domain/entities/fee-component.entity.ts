import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { FeeOfferEntity } from './fee-offer.entity'

/** One charge inside a fee offer. Table `fee_component`. */
@Entity('fee_component')
@Index('ix_fee_component_offer', ['offer'])
@Index('ix_fee_component_service', ['service'])
export class FeeComponentEntity extends BaseEntity {
  @Column('uuid') offer!: string
  @ManyToOne(() => FeeOfferEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'offer' })
  offerRecord?: FeeOfferEntity
  /** service.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) service!: string | null
  @Column('text') description!: string
  /** bigint comes back from the driver as a string. */
  @Column('bigint') amount!: string
}
