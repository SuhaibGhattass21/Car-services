import { Column, Entity, Index } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { REQUEST_METHODS, type RequestMethod } from '../enums/request-method.enum'
import { REQUEST_CHANNELS, type RequestChannel } from '../enums/request-channel.enum'
import { REQUEST_PRIORITIES, type RequestPriority } from '../enums/request-priority.enum'
import { REQUEST_STATES, type RequestState } from '../enums/request-state.enum'
import { REQUEST_VERIFICATIONS, type RequestVerification } from '../enums/request-verification.enum'

/** A customer's ask for service. Table `request`. Owner, vehicle, district and creator belong to other modules. */
@Entity('request')
@Index('ix_request_owner', ['owner'])
@Index('ix_request_vehicle', ['vehicle'])
@Index('ix_request_district', ['district'])
@Index('ix_request_creator', ['creator'])
@Index('ix_request_parent_job', ['parent_job'])
@Index('ix_case_request', ['district', 'state', 'created_at'])
export class RequestEntity extends BaseEntity {
  @Column('text', { unique: true }) ref!: string
  /** customer.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) owner!: string | null
  @Column('varchar', { length: 16 }) guest_phone!: string
  @Column('text') contact_name!: string
  @Column('timestamptz', { nullable: true }) verified_at!: Date | null
  @Column({ type: 'text', enum: REQUEST_VERIFICATIONS }) verification!: RequestVerification
  /** vehicle.id, ON DELETE RESTRICT */
  @Column('uuid') vehicle!: string
  @Column({ type: 'text', enum: REQUEST_CHANNELS }) channel!: RequestChannel
  @Column({ type: 'text', enum: REQUEST_PRIORITIES }) priority!: RequestPriority
  @Column('boolean') hazard!: boolean
  @Column('text') issue!: string
  /** district.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) district!: string | null
  @Column('text', { nullable: true }) address!: string | null
  @Column('numeric', { precision: 9, scale: 6, nullable: true }) lat!: string | null
  @Column('numeric', { precision: 9, scale: 6, nullable: true }) lon!: string | null
  @Column('timestamptz', { nullable: true }) preferred_at!: Date | null
  @Column({ type: 'text', enum: REQUEST_METHODS }) method!: RequestMethod
  /** principal.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) creator!: string | null
  /** job.id of the job this request follows up, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) parent_job!: string | null
  @Column({ type: 'text', enum: REQUEST_STATES }) state!: RequestState
}
