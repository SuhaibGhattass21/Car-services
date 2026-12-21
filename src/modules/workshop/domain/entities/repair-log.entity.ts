import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { StaffEntity } from '../../../identity/domain/entities/staff.entity'
import { WorkOrderEntity } from '../../../jobs/domain/entities/work-order.entity'
import { REPAIR_RESULTS, type RepairResult } from '../enums/repair-result.enum'
import { ProviderEntity } from './provider.entity'

/** What was actually done on a work order, how it was tested and how it ended. Table `repair_log`. */
@Entity('repair_log')
@Index('ix_repair_log_work', ['work'])
@Index('ix_repair_log_technician', ['technician'])
@Index('ix_repair_log_provider', ['provider'])
export class RepairLogEntity extends BaseEntity {
  @Column('uuid') work!: string
  @ManyToOne(() => WorkOrderEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'work' })
  workRecord?: WorkOrderEntity
  @Column('uuid') technician!: string
  @ManyToOne(() => StaffEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'technician' })
  technicianRecord?: StaffEntity
  @Column('uuid', { nullable: true }) provider!: string | null
  @ManyToOne(() => ProviderEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'provider' })
  providerRecord?: ProviderEntity | null
  @Column('text') performed!: string
  @Column('text') tests!: string
  @Column({ type: 'text', enum: REPAIR_RESULTS }) result!: RepairResult
  @Column('timestamptz') completed!: Date
  @Column('integer', { nullable: true }) rating!: number | null
  @Column('text', { nullable: true }) outcome!: string | null
}
