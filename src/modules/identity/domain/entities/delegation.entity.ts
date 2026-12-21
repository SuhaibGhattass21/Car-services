import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { DepartmentEntity } from './department.entity'
import { StaffEntity } from './staff.entity'

/** A manager delegating department authority to another staff member for a period. Table `delegation`. */
@Entity('delegation')
@Index('ix_delegation_department', ['department'])
@Index('ix_delegation_manager', ['manager'])
@Index('ix_delegation_delegate', ['delegate'])
export class DelegationEntity extends BaseEntity {
  @Column('uuid') department!: string
  @ManyToOne(() => DepartmentEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'department' })
  departmentRecord?: DepartmentEntity
  @Column('uuid') manager!: string
  @ManyToOne(() => StaffEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'manager' })
  managerRecord?: StaffEntity
  @Column('uuid') delegate!: string
  @ManyToOne(() => StaffEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'delegate' })
  delegateRecord?: StaffEntity
  @Column('timestamptz') starts!: Date
  @Column('timestamptz') ends!: Date
  @Column('text') reason!: string
}
