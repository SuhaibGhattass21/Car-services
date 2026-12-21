import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { CustomerEntity } from './customer.entity'
import { VehicleEntity } from './vehicle.entity'

/** Who owns, or owned, a vehicle. Table `ownership`. At most one open ownership per vehicle (`ux_owner`). */
@Entity('ownership')
@Index('ux_owner', ['vehicle'], { unique: true, where: '"ends" IS NULL' })
@Index('ix_ownership_customer', ['customer'])
@Index('ix_ownership_vehicle', ['vehicle'])
@Index('ix_ownership_verified_by', ['verified_by'])
@Index('ix_ownership_consent', ['consent'])
export class OwnershipEntity extends BaseEntity {
  @Column('uuid') customer!: string
  @ManyToOne(() => CustomerEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'customer' })
  customerRecord?: CustomerEntity
  @Column('uuid') vehicle!: string
  @ManyToOne(() => VehicleEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'vehicle' })
  vehicleRecord?: VehicleEntity
  @Column('timestamptz') starts!: Date
  @Column('timestamptz', { nullable: true }) ends!: Date | null
  @Column('timestamptz') declaration!: Date
  /** staff.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) verified_by!: string | null
  /** asset.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) consent!: string | null
}
