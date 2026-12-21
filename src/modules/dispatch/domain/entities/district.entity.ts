import { Column, Entity } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'

/** A service area with an approved boundary. Table `district`. */
@Entity('district')
export class DistrictEntity extends BaseEntity {
  @Column('text', { unique: true }) code!: string
  @Column('text') name!: string
  /** GeoJSON polygon. */
  @Column('jsonb') boundary!: unknown
  @Column('boolean') active!: boolean
}
