import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm'
import { generateSlug } from '@quiver/types'

@Entity('org')
@Index('IX_org_type', ['type'])
@Index('IX_org_deactivated_at', ['deactivatedAt'])
export class Org {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'varchar', length: 255 })
  name!: string

  @Column({ type: 'tinyint', unsigned: true })
  type!: number

  @Column({ type: 'boolean', default: false, name: 'is_hipaa_ce' })
  isHipaaCe!: boolean

  @Column({ type: 'boolean', default: false, name: 'represents_practice_business' })
  representsPracticeBusiness!: boolean

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
