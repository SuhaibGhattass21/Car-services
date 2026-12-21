import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import { StaffEntity } from '../../../identity/domain/entities/staff.entity'
import { TeamEntity } from './team.entity'

/** A staff member's period on a team. Table `team_member`. */
@Entity('team_member')
@Index('ix_team_member_team', ['team'])
@Index('ix_team_member_staff', ['staff'])
export class TeamMemberEntity extends BaseEntity {
  @Column('uuid') team!: string
  @ManyToOne(() => TeamEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'team' })
  teamRecord?: TeamEntity
  @Column('uuid') staff!: string
  @ManyToOne(() => StaffEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'staff' })
  staffRecord?: StaffEntity
  @Column('timestamptz') starts!: Date
  @Column('timestamptz', { nullable: true }) ends!: Date | null
}
