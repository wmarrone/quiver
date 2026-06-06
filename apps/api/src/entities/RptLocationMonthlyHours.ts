import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm'
import { Location } from './Location'
import { Org } from './Org'
import { User } from './User'

export type RptLocationMonthlyHoursSource = 'computed' | 'manual'

@Entity('rpt_location_monthly_hours')
@Index(
  'UQ_rpt_location_monthly_hours_org_location_month',
  ['orgId', 'locationId', 'year', 'month'],
  {
    unique: true,
  },
)
@Index('IX_rpt_location_monthly_hours_org_year_month', ['orgId', 'year', 'month'])
export class RptLocationMonthlyHours {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'int', name: 'location_id' })
  locationId!: number

  @Column({ type: 'smallint' })
  year!: number

  /** Calendar month 1–12 (UTC). */
  @Column({ type: 'tinyint' })
  month!: number

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  hours!: string

  @Column({ type: 'varchar', length: 16 })
  source!: RptLocationMonthlyHoursSource

  @Column({ type: 'int', nullable: true, name: 'updated_by_user_id' })
  updatedByUserId!: number | null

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

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'updated_by_user_id' })
  updatedByUser!: User | null
}
