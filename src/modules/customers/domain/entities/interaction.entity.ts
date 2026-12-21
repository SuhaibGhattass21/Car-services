import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { INTERACTION_CHANNELS, type InteractionChannel } from '../enums/interaction-channel.enum'
import { INTERACTION_DIRECTIONS, type InteractionDirection } from '../enums/interaction-direction.enum'
import {
  INTERACTION_VISIBILITIES,
  type InteractionVisibility,
} from '../enums/interaction-visibility.enum'
import { CustomerEntity } from './customer.entity'

/** A call, app chat or WhatsApp summary in the CRM log. Table `interaction`. */
@Entity('interaction')
@Index('ix_interaction_customer', ['customer'])
@Index('ix_interaction_request', ['request'])
@Index('ix_interaction_job', ['job'])
@Index('ix_interaction_agent', ['agent'])
export class InteractionEntity extends BaseEntity {
  @Column('uuid', { nullable: true }) customer!: string | null
  @ManyToOne(() => CustomerEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'customer' })
  customerRecord?: CustomerEntity | null
  /** request.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) request!: string | null
  /** job.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) job!: string | null
  /** staff.id, ON DELETE RESTRICT */
  @Column('uuid') agent!: string
  @Column({ type: 'text', enum: INTERACTION_CHANNELS }) channel!: InteractionChannel
  @Column({ type: 'text', enum: INTERACTION_DIRECTIONS }) direction!: InteractionDirection
  @Column('timestamptz') occurred!: Date
  @Column('text') summary!: string
  @Column('text') outcome!: string
  @Column('timestamptz', { nullable: true }) follow_up!: Date | null
  @Column({ type: 'text', enum: INTERACTION_VISIBILITIES }) visibility!: InteractionVisibility
  @Column('timestamptz', { nullable: true }) completed!: Date | null
}
