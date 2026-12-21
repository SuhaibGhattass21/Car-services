import { Column, Entity, Index, JoinColumn, ManyToOne, Unique } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { PrincipalEntity } from '../../../identity/domain/entities/principal.entity'
import { AssetEntity } from '../../../evidence/domain/entities/asset.entity'
import { SIGNATURE_CAPACITIES, type SignatureCapacity } from '../enums/signature-capacity.enum'
import { HandoverEntity } from './handover.entity'

/** One party's signature over the frozen content of a handover. Table `signature`. */
@Entity('signature')
@Index('ix_signature_handover', ['handover'])
@Index('ix_signature_signer', ['signer'])
@Index('ix_signature_proof', ['proof'])
@Unique(['handover', 'signer', 'digest'])
export class SignatureEntity extends BaseEntity {
  @Column('uuid') handover!: string
  @ManyToOne(() => HandoverEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'handover' })
  handoverRecord?: HandoverEntity
  @Column('uuid', { nullable: true }) signer!: string | null
  @ManyToOne(() => PrincipalEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'signer' })
  signerRecord?: PrincipalEntity | null
  @Column('text') party!: string
  @Column({ type: 'text', enum: SIGNATURE_CAPACITIES }) capacity!: SignatureCapacity
  @Column('uuid') proof!: string
  @ManyToOne(() => AssetEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'proof' })
  proofRecord?: AssetEntity
  @Column('text') digest!: string
  @Column('timestamptz') signed_at!: Date
}
