import { Column, Entity } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'

/** An organisational department. Table `department`. */
@Entity('department')
export class DepartmentEntity extends BaseEntity {
  @Column('text', { unique: true }) code!: string
  @Column('text') name_ar!: string
  @Column('text') name_en!: string
  @Column('boolean') active!: boolean
}
