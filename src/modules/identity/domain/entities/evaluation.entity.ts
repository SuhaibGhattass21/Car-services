import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { StaffEntity } from './staff.entity'

/** A written performance review of a staff member for a period. Table `evaluation`. */
@Entity('evaluation')
@Index('ix_evaluation_staff', ['staff'])
@Index('ix_evaluation_reviewer', ['reviewer'])
export class EvaluationEntity extends BaseEntity {
  @Column('uuid') staff!: string
  @ManyToOne(() => StaffEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'staff' })
  staffRecord?: StaffEntity
  @Column('uuid') reviewer!: string
  @ManyToOne(() => StaffEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'reviewer' })
  reviewerRecord?: StaffEntity
  @Column('date') starts!: string
  @Column('date') ends!: string
  @Column('integer') task_count!: number
  @Column('text') comments!: string
}
