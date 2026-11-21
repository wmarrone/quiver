import { In, type DataSource } from 'typeorm'
import {
  emptyAdjustmentBuckets,
  emptyVcpPlannerFacts,
  type VcpActualsHorizon,
  type VcpPlannerActualsResponse,
  type VcpPlannerActualsScope,
  type VcpPlannerActualsScopeKind,
} from '@quiver/types'
import { Location } from '../../entities/Location'
import { UNATTRIBUTED_LOCATION_ID } from './vcpAttributedLocation'
import { queryVcpPlannerActiveDatabaseActuals } from './vcpPlannerActiveDatabaseActuals'
import { queryVcpPlannerActiveDatabaseDeclineActuals } from './vcpPlannerActiveDatabaseDeclineActuals'
import { queryVcpPlannerAverageTransactionPriceActuals } from './vcpPlannerAverageTransactionPriceActuals'
import { queryVcpPlannerHoursAvailableActuals } from './vcpPlannerHoursAvailableActuals'
import { computeRevenuePerHourActual } from './vcpPlannerRevenuePerHourActuals'
import {
  computeUtilizationActual,
  queryVcpPlannerUsedProviderHoursActuals,
} from './vcpPlannerUsedProviderHoursActuals'
import { queryVcpPlannerRevenueActuals } from './vcpPlannerRevenueActuals'
import { queryVcpPlannerUnitActuals } from './vcpPlannerUnitActuals'
import { queryCloseReversalsByLocation } from '../metrics/closeReversal'
import { queryVcpPlannerNewPatientChannelActuals } from './vcpPlannerNewPatientChannelActuals'
import { queryVcpPlannerRepurchaseRateActuals } from './vcpPlannerRepurchaseRateActuals'
import { queryVcpPlannerOpportunisticTestingActuals } from './vcpPlannerOpportunisticTestingActuals'
import { queryVcpPlannerTestAppointmentOutcomeActuals } from './vcpPlannerTestAppointmentOutcomeActuals'
import { queryVcpPlannerTnsActuals } from './vcpPlannerTnsActuals'
import { queryVcpPlannerTpaEconomicsActuals } from './vcpPlannerTpaEconomicsActuals'
import { queryVcpPlannerPatientCohortFacts } from './vcpPlannerPatientCohortFacts'
import { queryVcpPlannerPatientOpportunityActuals } from './vcpPlannerPatientOpportunityActuals'
import { queryVcpPlannerVisitTimeActuals } from './vcpPlannerVisitTimeActuals'
import { getActualsFromSnapshot, type SnapshotActualsResult } from './vcpPlannerMetricSnapshot'
import { trailingMonthWindow } from './vcpTrailingWindow'
import { closeRateFromChannel, derivePlannerWindowRates } from './vcpPlannerDerivedRates'
import { VcpOrgRollupService } from './vcpOrgRollupService'

const emptyBreakdowns = {
  atp: emptyAdjustmentBuckets(),
  privateAtp: emptyAdjustmentBuckets(),
  tpaFit: emptyAdjustmentBuckets(),
  tpaAddl: emptyAdjustmentBuckets(),
}

function emptyActualsResponse(
  horizon: VcpActualsHorizon,
  computedAt: string,
  window: ReturnType<typeof trailingMonthWindow>,
): VcpPlannerActualsResponse {
  return {
    horizon,
    computedAt,
    periodStart: window.periodStart,
    periodEnd: window.periodEnd,
    practiceOrgCount: 0,
    practiceOrgSlugs: [],
    revenueCents: 0,
    revenueActual: null,
    revenueMonthlySeries: null,
    breakdowns: emptyBreakdowns,
    totalUnitCountActual: null,
    tpaUnitCountActual: null,
    tpaUnitPercentActual: null,
    averageTransactionPriceActual: null,
    privateAverageTransactionPriceActual: null,
    tpaFitFeeActual: null,
    tpaAddlRevenueActual: null,
    activeDatabaseCountActual: null,
    activeDatabaseMonthlySeries: null,
    activeDatabaseDeclineRateActual: null,
    activeDatabaseDeclineMonthlySeries: null,
    hoursAvailableActual: null,
    hoursAvailableMonthlySeries: null,
    usedProviderHoursActual: null,
    usedProviderHoursMonthlySeries: null,
    utilizationActual: null,
    revenuePerHourActual: null,
    patientOppScheduledCountActual: null,
    patientOppScheduledMonthlySeries: null,
    patientOpportunityCountActual: null,
    patientOpportunityMonthlySeries: null,
    patientOppCompletedRateActual: null,
    patientOppScheduledCompletedCountActual: null,
    testApptScheduledCountActual: null,
    testApptKeptCountActual: null,
    testApptNoShowCountActual: null,
    testApptCanceledCountActual: null,
    testApptNoShowRateActual: null,
    testApptCancelRateActual: null,
    opportunisticOppCountActual: null,
    opportunisticOppClosedCountActual: null,
    opportunisticCloseRateActual: null,
    opportunisticOppSharePercentActual: null,
    closeRateActual: null,
    newPatientTpaCountActual: null,
    newPatientPrivateCountActual: null,
    bookedTpaSoldPrivateCountActual: null,
    bookedPrivateSoldTpaCountActual: null,
    tpaCloseRateActual: null,
    newPatientChannelMonthlySeries: null,
    repurchaseRateActual: null,
    repurchasedCountActual: null,
    patientTestedNotSoldCountActual: null,
    facts: emptyVcpPlannerFacts(),
    minutesSpentExistingActual: null,
    existingPatientsSeenActual: null,
    minutesSpentNewHelpedActual: null,
    minutesSpentNewNotHelpedActual: null,
    minutesSpentTpaHelpedActual: null,
  }
}

export type GetActualsOptions = {
  /** Scope results to these locations within the focus org (practice rollup when absent). */
  locationIds?: number[]
  asOf?: Date
  /**
   * Scope kind/slug for response metadata. When omitted, inferred from locationIds
   * (practice when absent; location when a single id; operating_unit when multiple
   * without an explicit kind — callers should set kind for OU/tag).
   */
  scopeKind?: VcpPlannerActualsScopeKind
  scopeSlug?: string
  /** Caller's home org. Defaults to the focus, which is correct only at home. */
  homeOrgId?: number
  /**
   * Non-impersonating platform operator already admitted to the focus org.
   * Investor and customer sessions omit this.
   */
  operatorGrant?: boolean
}

function buildActualsScope(opts: {
  locationIds?: number[]
  scopeKind?: VcpPlannerActualsScopeKind
  scopeSlug?: string
}): VcpPlannerActualsScope {
  const locationIds = opts.locationIds
  if (locationIds == null) {
    return {
      kind: 'practice',
      locationCount: 0,
      excludesUnattributed: false,
    }
  }
  const kind: VcpPlannerActualsScopeKind =
    opts.scopeKind ?? (locationIds.length === 1 ? 'location' : 'operating_unit')
  const scope: VcpPlannerActualsScope = {
    kind,
    locationCount: locationIds.length,
    // Unit and tag rollups omit the unattributed bucket; disclose that in UI.
    excludesUnattributed: kind === 'operating_unit' || kind === 'tag',
  }
  if (kind === 'location' && locationIds.length === 1) {
    scope.locationId = locationIds[0]
  }
  if ((kind === 'operating_unit' || kind === 'tag') && opts.scopeSlug != null) {
    scope.slug = opts.scopeSlug
  }
  return scope
}

/**
 * A requested location id does not belong to any org in the caller's practice
 * rollup. Every metric query is org-scoped, so an out-of-scope id would
 * otherwise return an all-zero response indistinguishable from a real quiet
 * location. Controllers map this to 404. `locationId` is the first missing id.
 */
export class VcpPlannerLocationNotInScopeError extends Error {
  readonly locationId: number

  constructor(locationId: number) {
    super(`Location ${locationId} is not part of this practice rollup`)
    this.name = 'VcpPlannerLocationNotInScopeError'
    this.locationId = locationId
  }
}

export class VcpPlannerActualsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly rollupService: VcpOrgRollupService,
  ) {}

  /**
   * The unattributed sentinel (0) is always valid — it is a bucket, not a row.
   * Deactivated locations stay addressable so historical actuals remain viewable.
   */
  private async assertLocationsInScope(locationIds: number[], orgIds: number[]): Promise<void> {
    const toCheck = locationIds.filter((id) => id !== UNATTRIBUTED_LOCATION_ID)
    if (toCheck.length === 0) {
      return
    }
    const matches = await this.dataSource.getRepository(Location).find({
      where: { id: In(toCheck), orgId: In(orgIds) },
      select: ['id'],
    })
    const found = new Set(matches.map((row) => row.id))
    const missing = toCheck.find((id) => !found.has(id))
    if (missing != null) {
      throw new VcpPlannerLocationNotInScopeError(missing)
    }
  }

  async getActuals(
    focusOrgId: number,
    horizon: VcpActualsHorizon,
    options: GetActualsOptions | Date = {},
  ): Promise<VcpPlannerActualsResponse> {
    // Back-compat: third arg used to be `asOf: Date`.
    const opts: GetActualsOptions = options instanceof Date ? { asOf: options } : (options ?? {})
    const asOf = opts.asOf ?? new Date()
    const locationIds = opts.locationIds

    const window = trailingMonthWindow(horizon, asOf)
    const rollup = await this.rollupService.resolvePracticeOrgs(
      focusOrgId,
      opts.homeOrgId ?? focusOrgId,
      { operatorGrant: opts.operatorGrant === true },
    )
    const computedAt = asOf.toISOString()

    if (rollup.orgIds.length === 0) {
      return emptyActualsResponse(horizon, computedAt, window)
    }

    // Empty set is a caller footgun (invalid SQL IN ()); never run live metrics.
    if (locationIds != null && locationIds.length === 0) {
      const scope = buildActualsScope({
        locationIds,
        scopeKind: opts.scopeKind,
        scopeSlug: opts.scopeSlug,
      })
      return {
        ...emptyActualsResponse(horizon, computedAt, window),
        practiceOrgCount: rollup.orgIds.length,
        practiceOrgSlugs: rollup.orgSlugs,
        source: 'live',
        scope,
      }
    }

    if (locationIds != null) {
      await this.assertLocationsInScope(locationIds, rollup.orgIds)
    }

    const scope = buildActualsScope({
      locationIds,
      scopeKind: opts.scopeKind,
      scopeSlug: opts.scopeSlug,
    })

    const snapshotResult: SnapshotActualsResult = await getActualsFromSnapshot(
      this.dataSource,
      rollup.orgIds,
      horizon,
      rollup.orgSlugs,
      { locationIds, asOf },
    )
    if (snapshotResult.ok) {
      return { ...snapshotResult.actuals, source: 'snapshot', scope }
    }
    console.warn(
      `[vcp-planner] snapshot miss; falling back to live CDR ` +
        JSON.stringify({
          focusOrgId,
          orgIds: rollup.orgIds,
          horizon,
          locationIds: locationIds ?? null,
          missReason: snapshotResult.missReason,
        }),
    )

    const windowParams = { orgIds: rollup.orgIds, window, locationIds }
    const closeReversals = queryCloseReversalsByLocation(this.dataSource, windowParams)

    const [
      revenueActuals,
      unitActuals,
      atpActuals,
      tpaEconomicsActuals,
      activeDatabaseActuals,
      declineActuals,
      hoursActuals,
      usedHoursActuals,
      cohortFacts,
      visitTimeActuals,
      opportunityActuals,
      channelActuals,
      repurchaseRateActuals,
      tnsActuals,
      testApptActuals,
      opportunisticActuals,
    ] = await Promise.all([
      queryVcpPlannerRevenueActuals(this.dataSource, windowParams),
      queryVcpPlannerUnitActuals(this.dataSource, windowParams),
      queryVcpPlannerAverageTransactionPriceActuals(this.dataSource, windowParams),
      queryVcpPlannerTpaEconomicsActuals(this.dataSource, windowParams),
      queryVcpPlannerActiveDatabaseActuals(this.dataSource, windowParams),
      queryVcpPlannerActiveDatabaseDeclineActuals(this.dataSource, windowParams),
      queryVcpPlannerHoursAvailableActuals(this.dataSource, windowParams),
      queryVcpPlannerUsedProviderHoursActuals(this.dataSource, windowParams),
      queryVcpPlannerPatientCohortFacts(this.dataSource, windowParams),
      queryVcpPlannerVisitTimeActuals(this.dataSource, windowParams),
      queryVcpPlannerPatientOpportunityActuals(this.dataSource, windowParams),
      closeReversals.then((rows) =>
        queryVcpPlannerNewPatientChannelActuals(this.dataSource, windowParams, rows),
      ),
      closeReversals.then((rows) =>
        queryVcpPlannerRepurchaseRateActuals(this.dataSource, windowParams, rows),
      ),
      closeReversals.then((rows) => queryVcpPlannerTnsActuals(this.dataSource, windowParams, rows)),
      queryVcpPlannerTestAppointmentOutcomeActuals(this.dataSource, windowParams),
      closeReversals.then((rows) =>
        queryVcpPlannerOpportunisticTestingActuals(this.dataSource, windowParams, rows),
      ),
    ])

    const { revenueCents, revenueActual } = revenueActuals
    const derived = derivePlannerWindowRates({
      opportunisticClosed: opportunisticActuals.opportunisticOppClosedCountActual,
      opportunisticOpps: opportunisticActuals.opportunisticOppCountActual,
      testNoShow: testApptActuals.testApptNoShowCountActual,
      testCanceled: testApptActuals.testApptCanceledCountActual,
      testScheduled: testApptActuals.testApptScheduledCountActual,
      declineSeries: declineActuals.activeDatabaseDeclineMonthlySeries,
    })

    return {
      horizon,
      computedAt,
      periodStart: window.periodStart,
      periodEnd: window.periodEnd,
      source: 'live',
      scope,
      practiceOrgCount: rollup.orgIds.length,
      practiceOrgSlugs: rollup.orgSlugs,
      revenueCents,
      revenueActual,
      breakdowns: {
        atp: atpActuals.atpBuckets,
        privateAtp: atpActuals.privateAtpBuckets,
        tpaFit: tpaEconomicsActuals.fitBuckets,
        tpaAddl: tpaEconomicsActuals.addlBuckets,
      },
      revenueMonthlySeries: revenueActuals.revenueMonthlySeries,
      totalUnitCountActual: unitActuals.totalUnitCountActual,
      tpaUnitCountActual: unitActuals.tpaUnitCountActual,
      tpaUnitPercentActual: unitActuals.tpaUnitPercentActual,
      averageTransactionPriceActual: atpActuals.averageTransactionPriceActual,
      privateAverageTransactionPriceActual: atpActuals.privateAverageTransactionPriceActual,
      tpaFitFeeActual: tpaEconomicsActuals.tpaFitFeeActual,
      tpaAddlRevenueActual: tpaEconomicsActuals.tpaAddlRevenueActual,
      activeDatabaseCountActual: activeDatabaseActuals.activeDatabaseCountActual,
      activeDatabaseMonthlySeries: activeDatabaseActuals.activeDatabaseMonthlySeries,
      activeDatabaseDeclineRateActual: derived.activeDatabaseDeclineRateActual,
      activeDatabaseDeclineMonthlySeries: declineActuals.activeDatabaseDeclineMonthlySeries,
      hoursAvailableActual: hoursActuals.hoursAvailableActual,
      hoursAvailableMonthlySeries: hoursActuals.hoursAvailableMonthlySeries,
      usedProviderHoursActual: usedHoursActuals.usedProviderHoursActual,
      usedProviderHoursMonthlySeries: usedHoursActuals.usedProviderHoursMonthlySeries,
      utilizationActual: computeUtilizationActual(
        usedHoursActuals.usedProviderHoursActual,
        hoursActuals.hoursAvailableActual,
      ),
      revenuePerHourActual:
        hoursActuals.hoursAvailableActual == null
          ? null
          : computeRevenuePerHourActual(revenueActual, hoursActuals.hoursAvailableActual),
      patientOppScheduledCountActual: opportunityActuals.patientOppScheduledCountActual,
      patientOppScheduledMonthlySeries: opportunityActuals.patientOppScheduledMonthlySeries,
      patientOpportunityCountActual: opportunityActuals.patientOpportunityCountActual,
      patientOpportunityMonthlySeries: opportunityActuals.patientOpportunityMonthlySeries,
      patientOppCompletedRateActual: opportunityActuals.patientOppCompletedRateActual,
      patientOppScheduledCompletedCountActual:
        opportunityActuals.patientOppScheduledCompletedCountActual,
      testApptScheduledCountActual: testApptActuals.testApptScheduledCountActual,
      testApptKeptCountActual: testApptActuals.testApptKeptCountActual,
      testApptNoShowCountActual: testApptActuals.testApptNoShowCountActual,
      testApptCanceledCountActual: testApptActuals.testApptCanceledCountActual,
      testApptNoShowRateActual: derived.testApptNoShowRateActual,
      testApptCancelRateActual: derived.testApptCancelRateActual,
      opportunisticOppCountActual: opportunisticActuals.opportunisticOppCountActual,
      opportunisticOppClosedCountActual: opportunisticActuals.opportunisticOppClosedCountActual,
      opportunisticCloseRateActual: derived.opportunisticCloseRateActual,
      opportunisticOppSharePercentActual:
        opportunityActuals.patientOpportunityCountActual != null &&
        opportunityActuals.patientOpportunityCountActual > 0 &&
        opportunisticActuals.opportunisticOppCountActual != null
          ? Math.round(
              (opportunisticActuals.opportunisticOppCountActual /
                opportunityActuals.patientOpportunityCountActual) *
                10000,
            ) / 100
          : null,
      closeRateActual: closeRateFromChannel(channelActuals),
      newPatientTpaCountActual: channelActuals.newPatientTpaCountActual,
      newPatientPrivateCountActual: channelActuals.newPatientPrivateCountActual,
      bookedTpaSoldPrivateCountActual: channelActuals.bookedTpaSoldPrivateCountActual,
      bookedPrivateSoldTpaCountActual: channelActuals.bookedPrivateSoldTpaCountActual,
      tpaCloseRateActual: channelActuals.tpaCloseRateActual,
      newPatientChannelMonthlySeries: channelActuals.newPatientChannelMonthlySeries,
      repurchaseRateActual: repurchaseRateActuals.repurchaseRateActual,
      repurchasedCountActual: repurchaseRateActuals.repurchasedCount,
      patientTestedNotSoldCountActual: tnsActuals.patientTestedNotSoldCountActual,
      facts: cohortFacts,
      minutesSpentExistingActual: visitTimeActuals.minutesSpentExistingActual,
      existingPatientsSeenActual: visitTimeActuals.existingPatientsSeenActual,
      minutesSpentNewHelpedActual: visitTimeActuals.minutesSpentNewHelpedActual,
      minutesSpentNewNotHelpedActual: visitTimeActuals.minutesSpentNewNotHelpedActual,
      minutesSpentTpaHelpedActual: visitTimeActuals.minutesSpentTpaHelpedActual,
    }
  }
}

export function createVcpPlannerActualsService(dataSource: DataSource): VcpPlannerActualsService {
  return new VcpPlannerActualsService(dataSource, new VcpOrgRollupService(dataSource))
}
