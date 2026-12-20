import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { VISIBILITIES, type Visibility } from '../enums/visibility.enum'
import { AssetEntity } from './asset.entity'

/** Links a file to a record, with the visibility checked on every read. Table `attachment`. */
@Entity('attachment')
@Index('ix_attachment_asset', ['asset'])
export class AttachmentEntity extends BaseEntity {
  @Column('uuid') asset!: string
  @ManyToOne(() => AssetEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'asset' })
  assetRecord?: AssetEntity
  @Column('text') target_type!: string
  @Column('uuid') target!: string
  @Column('text') purpose!: string
  @Column({ type: 'text', enum: VISIBILITIES }) visibility!: Visibility
}
