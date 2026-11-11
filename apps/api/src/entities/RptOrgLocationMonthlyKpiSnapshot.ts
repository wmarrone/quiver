import type { HistoryAdjustmentBucketScalarKey } from '@quiver/types'
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm'

/** Practice-total slice. A real location id is positive. Zero is unattributed. */
export const KPI_HISTORY_PRACTICE_SLICE_LOCATION_ID = -1

export type MonthlyKpiPrimitives = {
  revenueCents: number
  totalUnits: number
  tpaUnits: number
  atpWeightedCents: number
  atpShareSum: number
  atpPrivateWeightedCents: number
  atpPrivateShareSum: number
  tpaFitCents: number
  tpaFitCount: number
  tpaAddlCents: number
  hours: number
  usedMinutes: number
  existingMinutes: number
  existingPatients: number
  newHelpedMinutes: number
  newHelpedPatients: number
  newNotHelpedMinutes: number
  newNotHelpedPatients: number
  tpaHelpedMinutes: number
  tpaHelpedPatients: number
  newPatientCount: number
  repurchaseOppCount: number
  newCohort: number
  repurchaseCohort: number
  activeDatabase: number
  declineFellOut: number
  declinePriorActive: number
  closeNewPatientCount: number
  closeClosedCount: number
  channelNewTpaCount: number
  channelNewPrivateCount: number
  channelBookedTpaSoldPrivateCount: number
  channelBookedPrivateSoldTpaCount: number
  channelBookedTpaClosedCount: number
  channelPrivate: number
  channelTpa: number
  repurchaseRateOppCount: number
  repurchasedCount: number
  tnsCount: number
  oppScheduledCount: number
  oppScheduledCompletedCount: number
  opportunityCount: number
  testApptScheduledCount: number
  testApptKeptCount: number
  testApptNoShowCount: number
  testApptCanceledCount: number
  opportunisticOppCount: number
  opportunisticOppClosedCount: number
  closeReversalNewCount: number
  closeReversalOpportunisticCount: number
  closeReversalRepurchaseCount: number
  closeReversalBookedTpaCount: number
  closeReversalBookedTpaBilledPrivateCount: number
  closeReversalBookedPrivateBilledTpaCount: number
  adjustmentNullLinkCount: number
  invoicedCents: number
  deliveredCents: number
  deliveredUnverifiedCents: number
  collectedCents: number
  adjustmentCents: number
  draftPaymentCents: number
  refundCents: number
  /** Present on the practice slice only. A count, never a patient id. */
  activeDatabasePracticeDistinct?: number
} & Record<HistoryAdjustmentBucketScalarKey, number>

/**
 * One stored month of KPI inputs for an org and a location slice.
 * Upsert only. A closed location keeps the rows it already has.
 */
@Entity('rpt_org_location_monthly_kpi_snapshot')
@Index('UQ_rpt_kpi_snapshot_org_location_month', ['orgId', 'locationId', 'year', 'month'], {
  unique: true,
})
// The unique key starts with org_id, so the stale-version read filters on that prefix.
// A version-column index is added only after a measured scan says the prefix is not enough.
export class RptOrgLocationMonthlyKpiSnapshot {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ name: 'org_id', type: 'int' })
  orgId!: number

  @Column({ name: 'location_id', type: 'int' })
  locationId!: number

  @Column({ type: 'smallint' })
  year!: number

  @Column({ type: 'tinyint' })
  month!: number

  @Column({ type: 'json' })
  primitives!: MonthlyKpiPrimitives

  @Column({ name: 'computation_version', type: 'int' })
  computationVersion!: number

  @Column({ name: 'definition_version', type: 'int' })
  definitionVersion!: number

  /** Mapping revision this row was written at. NULL reads as 0. */
  @Column({ name: 'concession_mapping_revision', type: 'int', nullable: true })
  concessionMappingRevision!: number | null

  @Column({ name: 'computed_at', type: 'datetime', precision: 3 })
  computedAt!: Date

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 3 })
  createdAt!: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 3 })
  updatedAt!: Date
}
