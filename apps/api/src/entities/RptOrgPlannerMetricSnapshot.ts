import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm'
import type { PlannerPrimitives } from '../services/vcp/vcpPlannerPrimitives'

/**
 * Nightly VCP planner metric primitives at org + location + horizon (T3/T12).
 *
 * Window-scoped metrics (visit-time, active-DB, close/decline, etc.) are not
 * month-additive, so the snapshot is keyed by horizon rather than month. Each
 * row stores an additive {@link PlannerPrimitives} slice as JSON:
 *   - `location_id = -1`  → full practice slice for the org (merge of all
 *     location slices); read path sums these across the rollup orgs.
 *   - `location_id >= 0`  → slice for a single location (0 = unattributed
 *     sentinel); read path serves location-scoped requests.
 *
 * The read path re-hydrates `primitives` and calls `assemblePlannerActuals`.
 * Reconciliation tests pin that output equal to the live metric-query path.
 */
export const PRACTICE_SLICE_LOCATION_ID = -1

@Entity('rpt_org_planner_metric_snapshot')
@Index('UQ_rpt_org_planner_metric_snapshot', ['orgId', 'locationId', 'horizon'], {
  unique: true,
})
@Index('IX_rpt_org_planner_metric_snapshot_org_horizon', ['orgId', 'horizon'])
export class RptOrgPlannerMetricSnapshot {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  /** -1 = practice slice; 0 = unattributed; >0 = location id. */
  @Column({ type: 'int', name: 'location_id' })
  locationId!: number

  /** Actuals horizon: 'T3' | 'T12'. */
  @Column({ type: 'varchar', length: 8 })
  horizon!: string

  @Column({ type: 'json' })
  primitives!: PlannerPrimitives

  /**
   * Metric-definition generation. A row written before the current constant is
   * a snapshot miss even when the JSON shape still matches.
   */
  @Column({ type: 'int', name: 'computation_version', default: 0 })
  computationVersion!: number

  /** Deployed definition version. A different value, including null, is a snapshot miss. */
  @Column({ type: 'int', name: 'definition_version', nullable: true })
  definitionVersion!: number | null

  /** Mapping revision this row was written at. NULL reads as 0. */
  @Column({ type: 'int', name: 'concession_mapping_revision', nullable: true })
  concessionMappingRevision!: number | null

  @Column({ type: 'datetime', precision: 3, name: 'computed_at' })
  computedAt!: Date

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date
}
