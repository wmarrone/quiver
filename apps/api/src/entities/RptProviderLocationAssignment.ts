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
import { CdrEhrUser } from './CdrEhrUser'
import { Location } from './Location'
import { Org } from './Org'

@Entity('rpt_provider_location_assignment')
@Index('IX_rpt_provider_location_assignment_org_location', ['orgId', 'locationId', 'deactivatedAt'])
@Index('IX_rpt_provider_location_assignment_org_provider', [
  'orgId',
  'cdrEhrUserId',
  'deactivatedAt',
])
export class RptProviderLocationAssignment {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'location_id' })
  locationId!: number

  @Column({ type: 'int', name: 'cdr_ehr_user_id' })
  cdrEhrUserId!: number

  @Column({ type: 'decimal', precision: 6, scale: 2, name: 'weekly_hours' })
  weeklyHours!: string

  @Column({ type: 'date', name: 'effective_start' })
  effectiveStart!: string

  @Column({ type: 'date', nullable: true, name: 'effective_end' })
  effectiveEnd!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => Location, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'location_id' })
  location!: Location

  @ManyToOne(() => CdrEhrUser, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'cdr_ehr_user_id' })
  cdrEhrUser!: CdrEhrUser

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
