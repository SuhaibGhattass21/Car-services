import { Check, Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { JobEntity } from '../../../jobs/domain/entities/job.entity'
import { RequestEntity } from '../../../jobs/domain/entities/request.entity'
import { PAYMENT_METHODS, type PaymentMethod } from '../enums/payment-method.enum'
import { PAYMENT_STATES, type PaymentState } from '../enums/payment-state.enum'

/** Money received for a request, cash or InstaPay, until Finance verifies it. Table `payment`. */
@Entity('payment')
@Index('ix_payment_request', ['request'])
@Index('ix_payment_job', ['job'])
@Index('ix_payment_receiver', ['receiver'])
@Index('ix_payment_proof', ['proof'])
@Index('ix_payment_verifier', ['verifier'])
@Index('ux_transfer', ['transaction_ref'], {
  unique: true,
  where: '"state" = \'verified\' AND "method" = \'instapay\'',
})
@Check('amount > 0')
export class PaymentEntity extends BaseEntity {
  @Column('uuid') request!: string
  @ManyToOne(() => RequestEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'request' })
  requestRecord?: RequestEntity
  @Column('uuid', { nullable: true }) job!: string | null
  @ManyToOne(() => JobEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'job' })
  jobRecord?: JobEntity | null
  @Column({ type: 'text', enum: PAYMENT_METHODS }) method!: PaymentMethod
  /** bigint comes back from the driver as a string. EGP minor units. */
  @Column('bigint') amount!: string
  @Column('char', { length: 3 }) currency!: string
  @Column('text') payer!: string
  /** staff.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) receiver!: string | null
  @Column('text', { nullable: true }) transaction_ref!: string | null
  /** asset.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) proof!: string | null
  @Column('timestamptz') received!: Date
  /** staff.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) verifier!: string | null
  @Column('timestamptz', { nullable: true }) verified!: Date | null
  @Column('text', { nullable: true }) rejection!: string | null
  @Column({ type: 'text', enum: PAYMENT_STATES }) state!: PaymentState
}
