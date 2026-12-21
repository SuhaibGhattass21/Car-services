import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { INVITATION_PURPOSES, type InvitationPurpose } from '../enums/invitation-purpose.enum'
import { PrincipalEntity } from './principal.entity'

/** A single-use link for activation or recovery. Table `invitation`. Only the token digest is stored. */
@Entity('invitation')
@Index('ix_invitation_actor', ['actor'])
export class InvitationEntity extends BaseEntity {
  @Column('uuid') actor!: string
  @ManyToOne(() => PrincipalEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'actor' })
  actorRecord?: PrincipalEntity
  @Column({ type: 'text', enum: INVITATION_PURPOSES }) purpose!: InvitationPurpose
  @Column('text', { unique: true }) token_hash!: string
  @Column('timestamptz') expires_at!: Date
  @Column('timestamptz', { nullable: true }) used_at!: Date | null
}
