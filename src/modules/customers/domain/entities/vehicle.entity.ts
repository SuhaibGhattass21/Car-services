import { Column, Entity, Index } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'

/** A vehicle, one per normalized plate. Table `vehicle`. Make, model and color are catalog lookups. */
@Entity('vehicle')
@Index('ix_vehicle_make', ['make'])
@Index('ix_vehicle_model', ['model'])
@Index('ix_vehicle_color', ['color'])
export class VehicleEntity extends BaseEntity {
  /** lookup.id (family make), ON DELETE RESTRICT */
  @Column('uuid') make!: string
  /** lookup.id (family model), ON DELETE RESTRICT */
  @Column('uuid') model!: string
  @Column('integer') model_year!: number
  @Column('text') plate!: string
  @Column('text', { unique: true }) normalized_plate!: string
  /** lookup.id (family color), ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) color!: string | null
  @Column('text', { nullable: true }) vin!: string | null
  @Column('integer', { nullable: true }) mileage!: number | null
  @Column('text', { nullable: true }) notes!: string | null
}
