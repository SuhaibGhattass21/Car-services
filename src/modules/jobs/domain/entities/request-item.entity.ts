import { Column, Entity, Index, JoinColumn, ManyToOne, Unique } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { RequestEntity } from './request.entity'

/** One service asked for on a request. Table `request_item`. Service and form belong to the catalog. */
@Entity('request_item')
@Unique(['request', 'service'])
@Index('ix_request_item_request', ['request'])
@Index('ix_request_item_service', ['service'])
@Index('ix_request_item_form', ['form'])
export class RequestItemEntity extends BaseEntity {
  @Column('uuid') request!: string
  @ManyToOne(() => RequestEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'request' })
  requestRecord?: RequestEntity
  /** service.id, ON DELETE RESTRICT */
  @Column('uuid') service!: string
  @Column('text', { nullable: true }) detail!: string | null
  /** submission.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) form!: string | null
}
