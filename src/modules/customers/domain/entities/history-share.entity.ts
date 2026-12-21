import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { OwnershipEntity } from './ownership.entity'

/** Consent to show a vehicle's earlier job history to a new owner. Table `history_share`. */
@Entity('history_share')
@Index('ix_history_share_ownership', ['ownership'])
@Index('ix_history_share_original_job', ['original_job'])
@Index('ix_history_share_consent', ['consent'])
export class HistoryShareEntity extends BaseEntity {
  @Column('uuid') ownership!: string
  @ManyToOne(() => OwnershipEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'ownership' })
  ownershipRecord?: OwnershipEntity
  /** job.id, ON DELETE RESTRICT */
  @Column('uuid') original_job!: string
  /** asset.id, ON DELETE RESTRICT */
  @Column('uuid') consent!: string
}
