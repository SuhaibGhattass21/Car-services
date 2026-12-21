import { Column, Entity } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { PRINCIPAL_KINDS, type PrincipalKind } from '../enums/principal-kind.enum'
import { PRINCIPAL_STATES, type PrincipalState } from '../enums/principal-state.enum'

/** A sign-in identity: customer, staff or contractor. Table `principal`. Secrets are stored only as hashes or ciphertext. */
@Entity('principal')
export class PrincipalEntity extends BaseEntity {
  @Column({ type: 'text', enum: PRINCIPAL_KINDS }) kind!: PrincipalKind
  @Column('varchar', { length: 16, nullable: true, unique: true }) phone!: string | null
  @Column('text', { nullable: true, unique: true }) login!: string | null
  @Column('text', { nullable: true }) email!: string | null
  @Column('text', { nullable: true }) password_hash!: string | null
  @Column('text', { nullable: true }) mfa_secret_cipher!: string | null
  @Column('timestamptz', { nullable: true }) verified_at!: Date | null
  @Column({ type: 'text', enum: PRINCIPAL_STATES }) state!: PrincipalState
}
