import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { StaffEntity } from '../../../identity/domain/entities/staff.entity'
import { RESOURCE_KINDS, type ResourceKind } from '../enums/resource-kind.enum'
import { ProviderEntity } from './provider.entity'

/** A workshop bay, technician or tool that can be booked. Table `resource`. */
@Entity('resource')
@Index('ix_resource_workshop', ['workshop'])
@Index('ix_resource_staff', ['staff'])
export class ResourceEntity extends BaseEntity {
  @Column('uuid') workshop!: string
  @ManyToOne(() => ProviderEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'workshop' })
  workshopRecord?: ProviderEntity
  @Column({ type: 'text', enum: RESOURCE_KINDS }) kind!: ResourceKind
  @Column('uuid', { nullable: true }) staff!: string | null
  @ManyToOne(() => StaffEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'staff' })
  staffRecord?: StaffEntity | null
  @Column('text') label!: string
  @Column('text') specialty!: string
  @Column('boolean') available!: boolean
}
