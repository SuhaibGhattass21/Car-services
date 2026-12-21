import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { PrincipalEntity } from './principal.entity'

/** One signed-in device. Table `session_record`. Only the digest of the token is stored. */
@Entity('session_record')
@Index('ix_session_record_actor', ['actor'])
export class SessionRecordEntity extends BaseEntity {
  @Column('uuid') actor!: string
  @ManyToOne(() => PrincipalEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'actor' })
  actorRecord?: PrincipalEntity
  @Column('text') device!: string
  @Column('text', { unique: true }) token_hash!: string
  @Column('timestamptz') expires_at!: Date
  @Column('timestamptz', { nullable: true }) revoked_at!: Date | null
  @Column('timestamptz', { nullable: true }) mfa_at!: Date | null
}
