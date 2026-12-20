import { Column, Entity, Index, Unique } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { POLICY_STATES, type PolicyState } from '../enums/policy-state.enum'

/** A versioned fee or threshold policy. Table `policy`. */
@Entity('policy')
@Unique(['family', 'scope', 'revision'])
@Index('ix_policy_approved_by', ['approved_by'])
export class PolicyEntity extends BaseEntity {
  @Column('text') family!: string
  @Column('text') scope!: string
  @Column('integer') revision!: number
  @Column('jsonb') values!: unknown
  @Column('timestamptz', { nullable: true }) effective_at!: Date | null
  /** staff.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) approved_by!: string | null
  @Column({ type: 'text', enum: POLICY_STATES }) state!: PolicyState
}
