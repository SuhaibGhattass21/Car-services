import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { TEAM_STATUSES, type TeamStatus } from '../enums/team-status.enum'
import { DistrictEntity } from './district.entity'

/** A field team that works one district. Table `team`. */
@Entity('team')
@Index('ix_team_district', ['district'])
export class TeamEntity extends BaseEntity {
  @Column('uuid') district!: string
  @ManyToOne(() => DistrictEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'district' })
  districtRecord?: DistrictEntity
  @Column('text') name!: string
  /** Ordered list of skill codes. */
  @Column('jsonb') skills!: string[]
  @Column({ type: 'text', enum: TEAM_STATUSES }) status!: TeamStatus
}
