import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { DepartmentEntity } from './department.entity'
import { PrincipalEntity } from './principal.entity'
import { EMPLOYMENT_TYPES } from '../enums/employment-type.enum'

/** A staff member or contractor, linked one to one with a principal. Table `staff`. */
@Entity('staff')
@Index('ix_staff_department', ['department'])
@Index('ix_staff_manager', ['manager'])
export class StaffEntity extends BaseEntity {
  @Column('uuid', { unique: true }) actor!: string
  @ManyToOne(() => PrincipalEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'actor' })
  actorRecord?: PrincipalEntity
  @Column('text', { unique: true }) employee_no!: string
  @Column('text') full_name!: string
  @Column('varchar', { length: 16 }) phone!: string
  @Column('text', { nullable: true }) contact!: string | null
  @Column('uuid') department!: string
  @ManyToOne(() => DepartmentEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'department' })
  departmentRecord?: DepartmentEntity
  @Column('uuid', { nullable: true }) manager!: string | null
  @ManyToOne(() => StaffEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'manager' })
  managerRecord?: StaffEntity | null
  @Column('text') job_title!: string
  @Column({ type: 'text', enum: EMPLOYMENT_TYPES }) employment!: 'employee' | 'contractor'
  @Column('date') start_date!: string
  @Column('date', { nullable: true }) end_date!: string | null
  @Column('boolean') active!: boolean
}
