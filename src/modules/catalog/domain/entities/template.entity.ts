import { Column, Entity, Unique } from 'typeorm'
import { BaseEntity } from '../../../../shared/base.entity'
import {
  TEMPLATE_KINDS,
  TEMPLATE_STATES,
  type TemplateKind,
  type TemplateState,
} from '../enums/template-state.enum'

/** A versioned workflow or form definition. Table `template`. Published revisions are never edited. */
@Entity('template')
@Unique(['kind', 'code', 'revision'])
export class TemplateEntity extends BaseEntity {
  @Column({ type: 'text', enum: TEMPLATE_KINDS }) kind!: TemplateKind
  @Column('text') code!: string
  @Column('integer') revision!: number
  @Column('jsonb') rules!: unknown
  @Column({ type: 'text', enum: TEMPLATE_STATES }) state!: TemplateState
}
