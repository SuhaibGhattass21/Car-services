import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { CHALLENGE_PURPOSES, type ChallengePurpose } from '../enums/challenge-purpose.enum'
import { PrincipalEntity } from './principal.entity'

/** A one-time phone code, optionally bound to one record revision. Table `challenge`. */
@Entity('challenge')
@Index('ix_challenge_actor', ['actor'])
export class ChallengeEntity extends BaseEntity {
  @Column('uuid', { nullable: true }) actor!: string | null
  @ManyToOne(() => PrincipalEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'actor' })
  actorRecord?: PrincipalEntity | null
  @Column('varchar', { length: 16 }) phone!: string
  @Column({ type: 'text', enum: CHALLENGE_PURPOSES }) purpose!: ChallengePurpose
  @Column('uuid', { nullable: true }) target!: string | null
  @Column('integer', { nullable: true }) revision!: number | null
  @Column('text', { nullable: true }) digest!: string | null
  @Column('text') code_hash!: string
  @Column('timestamptz') expires_at!: Date
  @Column('integer') attempts!: number
  @Column('timestamptz', { nullable: true }) consumed_at!: Date | null
}
