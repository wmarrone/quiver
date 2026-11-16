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
import { generateSlug, type MarketingSupportListActivationChannel } from '@quiver/types'
import { Org } from './Org'
import { CdrPatient } from './CdrPatient'
import { CdrVisit } from './CdrVisit'
import { CdrPatientDevice } from './CdrPatientDevice'
import { MarketingSupportList } from './MarketingSupportList'
import { MarketingSupportListRun } from './MarketingSupportListRun'

@Entity('marketing_support_list_membership')
@Index('UQ_mslm_list_patient_trigger', ['listId', 'patientId', 'triggerKey'], { unique: true })
@Index('IX_mslm_org_list', ['orgId', 'listId', 'deactivatedAt'])
@Index('IX_mslm_first_added_run', ['firstAddedRunId'])
export class MarketingSupportListMembership {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'int', name: 'list_id' })
  listId!: number

  @Column({ type: 'int', name: 'patient_id' })
  patientId!: number

  @Column({ type: 'bigint', nullable: true, name: 'triggering_visit_id' })
  triggeringVisitId!: string | null

  @Column({ type: 'int', nullable: true, name: 'triggering_device_id' })
  triggeringDeviceId!: number | null

  @Column({ type: 'varchar', length: 40, name: 'trigger_key' })
  triggerKey!: string

  @Column({ type: 'datetime', precision: 3, name: 'hit_at' })
  hitAt!: Date

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'activated_at' })
  activatedAt!: Date | null

  @Column({ type: 'varchar', length: 16, nullable: true, name: 'activation_channel' })
  activationChannel!: MarketingSupportListActivationChannel | null

  @Column({ type: 'varchar', length: 24, nullable: true, name: 'activation_destination_slug' })
  activationDestinationSlug!: string | null

  @Column({ type: 'int', nullable: true, name: 'last_run_id' })
  lastRunId!: number | null

  /**
   * The run that inserted this row. Insert-only: a later save must not clear it.
   * No relation — a JoinColumn on this id can write the column from save().
   */
  @Column({ type: 'int', nullable: true, name: 'first_added_run_id', update: false })
  firstAddedRunId!: number | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => MarketingSupportList, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'list_id' })
  list!: MarketingSupportList

  @ManyToOne(() => CdrPatient, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'patient_id' })
  patient!: CdrPatient

  @ManyToOne(() => CdrVisit, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'triggering_visit_id' })
  triggeringVisit!: CdrVisit | null

  @ManyToOne(() => CdrPatientDevice, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'triggering_device_id' })
  triggeringDevice!: CdrPatientDevice | null

  @ManyToOne(() => MarketingSupportListRun, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'last_run_id' })
  lastRun!: MarketingSupportListRun | null

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
