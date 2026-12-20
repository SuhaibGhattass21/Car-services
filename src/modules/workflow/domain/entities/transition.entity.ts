import { Column, Entity, Index } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'

/** Append-only state change of any record. Table `transition`. The application role cannot update it. */
@Entity('transition')
@Index('ix_transition_actor', ['actor'])
export class TransitionEntity extends BaseEntity {
  @Column('text') target_type!: string
  @Column('uuid') target!: string
  @Column('text', { nullable: true }) previous!: string | null
  @Column('text') current!: string
  @Column('text', { nullable: true }) reason!: string | null
  /** principal.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) actor!: string | null
  @Column('timestamptz') occurred!: Date
  @Column('uuid') correlation!: string
}
