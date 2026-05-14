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
import { CdrSourceCapture } from './CdrSourceCapture'

@Entity('cdr_patient')
@Index('IX_cdr_patient_org_deactivated', ['orgId', 'deactivatedAt'])
@Index('IX_cdr_patient_org_created', ['orgId', 'createdAt'])
@Index('UQ_cdr_patient_org_ehr', ['orgId', 'ehrSystem', 'ehrId'], { unique: true })
export class CdrPatient {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'bigint', name: 'source_capture_id' })
  sourceCaptureId!: string

  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'ehr_system' })
  ehrSystem!: number | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'ehr_id' })
  ehrId!: string | null

  @Column({ type: 'varchar', length: 100, nullable: true, name: 'given_name' })
  givenName!: string | null

  @Column({ type: 'varchar', length: 100, nullable: true, name: 'family_name' })
  familyName!: string | null

  @Column({ type: 'date', nullable: true, name: 'date_of_birth' })
  dateOfBirth!: string | null

  @Column({ type: 'varchar', length: 20, nullable: true })
  sex!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true })
  email!: string | null

  @Column({ type: 'varchar', length: 20, nullable: true })
  phone!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => CdrSourceCapture, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'source_capture_id' })
  sourceCapture!: CdrSourceCapture

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
