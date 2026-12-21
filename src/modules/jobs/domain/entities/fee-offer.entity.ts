import { Column, Entity, Index, JoinColumn, ManyToOne, Unique } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { FEE_OFFER_PURPOSES, type FeeOfferPurpose } from '../enums/fee-offer-purpose.enum'
import { FEE_OFFER_STATES, type FeeOfferState } from '../enums/fee-offer-state.enum'
import { RequestEntity } from './request.entity'

/** A priced offer for a request, accepted by the customer. Table `fee_offer`. One published offer per request and purpose. */
@Entity('fee_offer')
@Unique(['request', 'revision', 'purpose'])
@Index('ux_active_fee', ['request', 'purpose'], { unique: true, where: '"state" = \'published\'' })
@Index('ix_fee_offer_request', ['request'])
@Index('ix_fee_offer_policy', ['policy'])
@Index('ix_fee_offer_proposed_by', ['proposed_by'])
@Index('ix_fee_offer_approved_by', ['approved_by'])
@Index('ix_fee_offer_accepted_by', ['accepted_by'])
@Index('ix_fee_offer_challenge', ['challenge'])
export class FeeOfferEntity extends BaseEntity {
  @Column('uuid') request!: string
  @ManyToOne(() => RequestEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'request' })
  requestRecord?: RequestEntity
  @Column('integer') revision!: number
  @Column({ type: 'text', enum: FEE_OFFER_PURPOSES }) purpose!: FeeOfferPurpose
  @Column('numeric', { precision: 16, scale: 4, nullable: true }) distance_km!: string | null
  /** bigint comes back from the driver as a string. */
  @Column('bigint') fees!: string
  @Column('bigint') deposit!: string
  @Column('text', { nullable: true }) reason!: string | null
  /** policy.id, ON DELETE RESTRICT */
  @Column('uuid') policy!: string
  /** staff.id, ON DELETE RESTRICT */
  @Column('uuid') proposed_by!: string
  /** staff.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) approved_by!: string | null
  /** principal.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) accepted_by!: string | null
  @Column('timestamptz', { nullable: true }) accepted_at!: Date | null
  /** challenge.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) challenge!: string | null
  @Column({ type: 'text', enum: FEE_OFFER_STATES }) state!: FeeOfferState
}
