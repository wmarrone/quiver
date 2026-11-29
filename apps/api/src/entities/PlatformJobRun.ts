import { generateSlug, type PlatformJobOutcome } from '@quiver/types'
import { BeforeInsert, Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm'

/**
 * One execution heartbeat of a scheduled platform background job (R4).
 * Never stores PHI, patient identifiers, or raw upstream error strings.
 */
@Entity('platform_job_run')
@Index('UQ_platform_job_run_slug', ['slug'], { unique: true })
@Index('IX_platform_job_run_key_started', ['jobKey', 'startedAt'])
@Index('IX_platform_job_run_started', ['startedAt'])
export class PlatformJobRun {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ type: 'varchar', length: 24 })
  slug!: string

  @Column({ type: 'varchar', length: 64, name: 'job_key' })
  jobKey!: string

  @Column({ type: 'datetime', precision: 3, name: 'started_at' })
  startedAt!: Date

  @Column({ type: 'datetime', precision: 3, name: 'finished_at', nullable: true })
  finishedAt!: Date | null

  @Column({ type: 'varchar', length: 16, nullable: true })
  outcome!: PlatformJobOutcome | null

  @Column({ type: 'json', nullable: true })
  counts!: Record<string, number> | null

  @Column({ type: 'varchar', length: 64, name: 'error_code', nullable: true })
  errorCode!: string | null

  @BeforeInsert()
  ensureSlug(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
