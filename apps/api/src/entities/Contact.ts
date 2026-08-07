import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm'
import { generateSlug } from '@quiver/types'
import { Org } from './Org'

@Entity('contact')
@Index('IX_contact_org_deactivated', ['orgId', 'deactivatedAt'])
export class Contact {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 50, nullable: true })
  prefix!: string | null

  @Column({ type: 'varchar', length: 120, name: 'first_name' })
  firstName!: string

  @Column({ type: 'varchar', length: 120, name: 'last_name' })
  lastName!: string

  @Column({ type: 'varchar', length: 50, nullable: true })
  suffix!: string | null

  @Column({ type: 'varchar', length: 320, nullable: true })
  email!: string | null

  @Column({ type: 'varchar', length: 40, nullable: true })
  phone!: string | null

  @Column({ type: 'varchar', length: 10, nullable: true, name: 'phone_ext' })
  phoneExt!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true })
  title!: string | null

  @Column({ type: 'text', nullable: true })
  notes!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
