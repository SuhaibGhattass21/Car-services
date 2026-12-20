import { CreateDateColumn, PrimaryColumn, UpdateDateColumn, VersionColumn } from 'typeorm'

/** Columns every table has. Entities extend this and add their own. */
export abstract class BaseEntity {
  @PrimaryColumn('uuid') id!: string
  @VersionColumn() version!: number
  @CreateDateColumn({ type: 'timestamptz' }) created_at!: Date
  @UpdateDateColumn({ type: 'timestamptz' }) updated_at!: Date
}
