import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { VehicleEntity } from '../../../customers/domain/entities/vehicle.entity'
import { CUSTODY_STATES, type CustodyState } from '../enums/custody-state.enum'

/** One possession chain of a vehicle, which may cover several jobs. Table `custody`. */
@Entity('custody')
@Index('ix_custody_vehicle', ['vehicle'])
export class CustodyEntity extends BaseEntity {
  @Column('uuid') vehicle!: string
  @ManyToOne(() => VehicleEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'vehicle' })
  vehicleRecord?: VehicleEntity
  @Column('timestamptz') opened!: Date
  @Column('timestamptz', { nullable: true }) returned!: Date | null
  @Column({ type: 'text', enum: CUSTODY_STATES }) state!: CustodyState
}
