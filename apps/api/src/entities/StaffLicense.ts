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
import { User } from './User'

/**
 * Person-level state professional licensure record (`staff_license`).
 * Active uniqueness per `(user_id, state, license_type)` is enforced both in the
 * service transaction (`user` row `FOR UPDATE`) and by the DB `STORED` generated
 * `active_slot` column (`IF(deactivated_at IS NULL, 1, NULL)`).
 */
@Entity('staff_license')
@Index('IX_staff_license_user_active', ['userId', 'deactivatedAt'])
@Index('IX_staff_license_dates', ['deactivatedAt', 'expiresOn', 'renewsOn'])
@Index('IX_staff_license_state_active', ['state', 'deactivatedAt'])
export class StaffLicense {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'user_id' })
  userId!: number

  @Column({ type: 'varchar', length: 2 })
  state!: string

  /** Code from `STAFF_LICENSE_TYPES` in `@quiver/types`. */
  @Column({ type: 'tinyint', unsigned: true, name: 'license_type' })
  licenseType!: number

  @Column({ type: 'varchar', length: 100, name: 'license_number' })
  licenseNumber!: string

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'issuing_authority' })
  issuingAuthority!: string | null

  @Column({ type: 'date', nullable: true, name: 'issued_on', utc: true })
  issuedOn!: string | null

  @Column({ type: 'date', nullable: true, name: 'expires_on', utc: true })
  expiresOn!: string | null

  @Column({ type: 'date', nullable: true, name: 'renews_on', utc: true })
  renewsOn!: string | null

  /** Code from `LICENSE_STATUSES` in `@quiver/types`. */
  @Column({ type: 'tinyint', unsigned: true })
  status!: number

  @Column({ type: 'text', nullable: true })
  notes!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  user!: User

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
