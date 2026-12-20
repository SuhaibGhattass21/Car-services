import { Column, Entity, Index } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { ASSET_STATES, type AssetState } from '../enums/asset-state.enum'

/** An uploaded file in private storage. Table `asset`. Only a clean asset can be downloaded. */
@Entity('asset')
@Index('ix_asset_owner', ['owner'])
@Index('ix_asset_previous', ['previous'])
export class AssetEntity extends BaseEntity {
  /** principal.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) owner!: string | null
  @Column('text', { unique: true }) object_key!: string
  @Column('text') media_type!: string
  /** bigint comes back from the driver as a string. */
  @Column('bigint') bytes!: string
  @Column('text') checksum!: string
  @Column('timestamptz', { nullable: true }) captured!: Date | null
  /** The earlier revision of this file, asset.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) previous!: string | null
  @Column({ type: 'text', enum: ASSET_STATES }) state!: AssetState
}
