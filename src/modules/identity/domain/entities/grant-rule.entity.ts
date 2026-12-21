import { Column, Entity, Index, JoinColumn, ManyToOne, Unique } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { RoleEntity } from './role.entity'
import { GRANT_SCOPES, type GrantScope } from '../enums/grant-scope.enum'

/** Allows a role one operation at one scope. Table `grant_rule`. */
@Entity('grant_rule')
@Index('ix_grant_rule_role', ['role'])
@Unique('grant_rule_role_operation_scope_key', ['role', 'operation', 'scope'])
export class GrantRuleEntity extends BaseEntity {
  @Column('uuid') role!: string
  @ManyToOne(() => RoleEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'role' })
  roleRecord?: RoleEntity
  @Column('text') operation!: string
  @Column({ type: 'text', enum: GRANT_SCOPES }) scope!: GrantScope
  @Column('boolean') active!: boolean
}
