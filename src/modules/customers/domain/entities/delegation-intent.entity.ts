import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { CustomerEntity } from './customer.entity'
import { VehicleEntity } from './vehicle.entity'

/** An owner's prepared delegation, bound to a request later. Table `delegation_intent`. */
@Entity('delegation_intent')
@Index('ix_delegation_intent_owner', ['owner'])
@Index('ix_delegation_intent_vehicle', ['vehicle'])
export class DelegationIntentEntity extends BaseEntity {
  @Column('uuid') owner!: string
  @ManyToOne(() => CustomerEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'owner' })
  ownerRecord?: CustomerEntity
  @Column('uuid') vehicle!: string
  @ManyToOne(() => VehicleEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'vehicle' })
  vehicleRecord?: VehicleEntity
  @Column('text') name!: string
  @Column('varchar', { length: 16 }) phone!: string
  @Column('boolean') pickup!: boolean
  @Column('boolean') collection!: boolean
  /** request.id, unique, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true, unique: true }) request!: string | null
  @Column('timestamptz', { nullable: true }) revoked!: Date | null
}
