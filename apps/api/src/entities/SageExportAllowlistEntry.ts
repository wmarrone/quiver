import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm'
import { generateSlug } from '@quiver/types'
import { Org } from './Org'
import { User } from './User'

@Entity('sage_export_allowlist_entry')
@Index('UQ_sage_export_allowlist_org', ['orgId'], { unique: true })
export class SageExportAllowlistEntry {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'int', name: 'created_by_user_id' })
  createdByUserId!: number

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deleted_at' })
  deletedAt!: Date | null

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'created_by_user_id' })
  createdByUser!: User

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
