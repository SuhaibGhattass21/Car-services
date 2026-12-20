import { Column, Entity, Index, JoinColumn, ManyToOne, Unique } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'

/** A reference option such as a make, model, category or bundle. Table `lookup`. A model's parent is its make. */
@Entity('lookup')
@Unique(['family', 'code'])
@Index('ix_lookup_parent', ['parent'])
@Index('ix_public_lookup', ['family', 'updated_at', 'id'], { where: '"active"' })
export class LookupEntity extends BaseEntity {
  @Column('text') family!: string
  @Column('text') code!: string
  @Column('uuid', { nullable: true }) parent!: string | null
  @ManyToOne(() => LookupEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'parent' })
  parentRecord?: LookupEntity | null
  @Column('text') label_en!: string
  @Column('text') label_ar!: string
  @Column('boolean') active!: boolean
}
