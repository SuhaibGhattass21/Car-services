import { Column, Entity, Index } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'

/** Append-only record of who did what. Table `audit_event`. The application role cannot update it. */
@Entity('audit_event')
@Index('ix_audit_event_actor', ['actor'])
export class AuditEventEntity extends BaseEntity {
  /** principal.id, ON DELETE RESTRICT */
  @Column('uuid', { nullable: true }) actor!: string | null
  @Column('text') action!: string
  @Column('text') target_type!: string
  @Column('uuid') target!: string
  @Column('jsonb', { nullable: true }) before_data!: unknown
  @Column('jsonb', { nullable: true }) after_data!: unknown
  @Column('text', { nullable: true }) reason!: string | null
  @Column('uuid') correlation!: string
  @Column('timestamptz') occurred!: Date
}
