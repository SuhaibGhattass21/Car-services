import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { DepartmentEntity } from './department.entity'

/** A named set of permissions, optionally tied to a department. Table `role`. */
@Entity('role')
@Index('ix_role_department', ['department'])
export class RoleEntity extends BaseEntity {
  @Column('text', { unique: true }) code!: string
  @Column('uuid', { nullable: true }) department!: string | null
  @ManyToOne(() => DepartmentEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'department' })
  departmentRecord?: DepartmentEntity | null
  @Column('text') label!: string
  @Column('boolean') active!: boolean
}
