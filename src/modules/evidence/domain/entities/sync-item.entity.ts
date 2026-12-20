import { Column, Entity, Index, Unique } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { SYNC_OUTCOMES, type SyncOutcome } from '../enums/sync-outcome.enum'

/** One offline event replayed by a staff device, kept so a replay is answered the same way. Table `sync_item`. */
@Entity('sync_item')
@Unique(['staff', 'device', 'client_id'])
@Index('ix_sync_item_staff', ['staff'])
export class SyncItemEntity extends BaseEntity {
  /** staff.id, ON DELETE RESTRICT */
  @Column('uuid') staff!: string
  @Column('text') device!: string
  @Column('uuid') client_id!: string
  @Column('uuid') target!: string
  @Column('integer') version_seen!: number
  @Column('timestamptz') captured!: Date
  @Column({ type: 'text', enum: SYNC_OUTCOMES }) outcome!: SyncOutcome
}
