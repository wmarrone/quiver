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

/**
 * One open/closed window for a location on a given day of week.
 * Multiple rows per day are allowed (split shifts). Always accessed via parent Location.
 */
@Entity('location_hours')
@Index('IX_location_hours_location', ['locationId'])
export class LocationHours {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'int', name: 'location_id' })
  locationId!: number

  /** Code from `DAYS_OF_WEEK` in `@quiver/types` (0 = Sunday … 6 = Saturday). */
  @Column({ type: 'tinyint', unsigned: true, name: 'day_of_week' })
  dayOfWeek!: number

  /** Local open time as `HH:MM:SS` (MySQL TIME); null when closed / unset. */
  @Column({ type: 'time', nullable: true, name: 'opens_at' })
  opensAt!: string | null

  /** Local close time as `HH:MM:SS` (MySQL TIME); null when closed / unset. */
  @Column({ type: 'time', nullable: true, name: 'closes_at' })
  closesAt!: string | null

  @Column({ type: 'tinyint', width: 1, name: 'is_closed', default: false })
  isClosed!: boolean

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => Location, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'location_id' })
  location!: Location
}
