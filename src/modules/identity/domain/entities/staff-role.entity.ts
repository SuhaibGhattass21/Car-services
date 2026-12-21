import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { StaffEntity } from './staff.entity'
import { RoleEntity } from './role.entity'

/** A role held by a staff member for a period. Table `staff_role`. */
@Entity('staff_role')
@Index('ix_staff_role_staff', ['staff'])
@Index('ix_staff_role_role', ['role'])
export class StaffRoleEntity extends BaseEntity {
  @Column('uuid') staff!: string
  @ManyToOne(() => StaffEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'staff' })
  staffRecord?: StaffEntity
  @Column('uuid') role!: string
  @ManyToOne(() => RoleEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'role' })
  roleRecord?: RoleEntity
  @Column('timestamptz') starts!: Date
  @Column('timestamptz', { nullable: true }) ends!: Date | null
}
