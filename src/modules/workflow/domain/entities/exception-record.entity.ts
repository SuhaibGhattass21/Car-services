import { Column, Entity, Index } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { EXCEPTION_STATES, type ExceptionState } from '../enums/exception-state.enum'

/** A request to act against a rule, with its reason and evidence. Table `exception_record`. */
@Entity('exception_record')
@Index('ix_exception_record_requester', ['requester'])
@Index('ix_exception_record_evidence', ['evidence'])
export class ExceptionRecordEntity extends BaseEntity {
  @Column('text') target_type!: string
  @Column('uuid') target!: string
  @Column('integer') revision!: number
  @Column('text') action!: string
  /** staff.id, ON DELETE RESTRICT */
  @Column('uuid') requester!: string
  @Column('text') reason!: string
  /** asset.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) evidence!: string | null
  @Column({ type: 'text', enum: EXCEPTION_STATES }) state!: ExceptionState
}
