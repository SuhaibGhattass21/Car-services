import { Check, Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { FeeComponentEntity } from '../../../jobs/domain/entities/fee-component.entity'
import { PaymentEntity } from './payment.entity'

/** A slice of a verified payment applied to one charge, invoice line or quote deposit. Table `allocation`. */
@Entity('allocation')
@Index('ix_allocation_payment', ['payment'])
@Index('ix_allocation_invoice_line', ['invoice_line'])
@Index('ix_allocation_component', ['component'])
@Index('ix_allocation_quote', ['quote'])
@Index('ix_allocation_reversed_by', ['reversed_by'])
@Check('amount > 0')
export class AllocationEntity extends BaseEntity {
  @Column('uuid') payment!: string
  @ManyToOne(() => PaymentEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'payment' })
  paymentRecord?: PaymentEntity
  /** invoice_line.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) invoice_line!: string | null
  @Column('uuid', { nullable: true }) component!: string | null
  @ManyToOne(() => FeeComponentEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'component' })
  componentRecord?: FeeComponentEntity | null
  /** quotation.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) quote!: string | null
  /** bigint comes back from the driver as a string. EGP minor units. */
  @Column('bigint') amount!: string
  @Column('uuid', { nullable: true }) reversed_by!: string | null
  @ManyToOne(() => AllocationEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'reversed_by' })
  reversedByRecord?: AllocationEntity | null
}
