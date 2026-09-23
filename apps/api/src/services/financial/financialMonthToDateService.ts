import { In, type DataSource } from 'typeorm'
import {
  FINANCIAL_BILLING_QUEUE_STATUSES,
  type FinancialDashboardView,
  type FinancialForecastResponse,
  type FinancialFreshness,
  type FinancialLocationMoneyRow,
  type FinancialMonthToDateResponse,
  type FinancialMonthToDateTotals,
  type FinancialLedgerResponse,
  type FinancialOpportunityVisitResponse,
  type FinancialWorklistResponse,
} from '@quiver/types'
import { CdrAdjustment } from '../../entities/CdrAdjustment'
import { CdrAppointmentType } from '../../entities/CdrAppointmentType'
import { CdrInboundFile } from '../../entities/CdrInboundFile'
import { CdrInvoice } from '../../entities/CdrInvoice'
import { CdrLineItem } from '../../entities/CdrLineItem'
import { CdrPayment } from '../../entities/CdrPayment'
import { CdrVisit } from '../../entities/CdrVisit'
import { Org } from '../../entities/Org'
import { OrgEhrConnection } from '../../entities/OrgEhrConnection'
import {
  billingInboundCentsSql,
  billingRefundOutflowCentsSql,
  billingTransactionSignedCentsSql,
} from '../cdr/billingTransactionSignedCents'
import { attributedLocationSql, UNATTRIBUTED_LOCATION_ID } from '../vcp/vcpAttributedLocation'
import { EXCLUDED_INVOICE_STATUSES } from '../vcp/vcpPlannerInvoiceWindow'
import { VcpOrgRollupService } from '../vcp/vcpOrgRollupService'
import {
  catalogHeadingYearMonth,
  loadFinancialCatalog,
  type FinancialCatalog,
} from './financialCatalog'
import { centsString, parseCents } from './financialCents'
import { foldBillingQueueByLocation } from './financialBillingQueue'
import {
  FINANCIAL_DELIVERED_DEVICE_CODES,
  financialDeliveredCandidateSql,
  financialDeliveredDayModeSql,
  financialDeliveredInstantSql,
  financialDeliveredUnverifiedCaseSql,
} from './deliveredClassification'
import { applyFinancialForecastOpportunityWhere } from './financialForecastOpportunity'
import {
  locationInstantWindowOr,
  locationServiceDeliveredWindowOr,
} from './financialLocationPredicates'
import { asDate, asLocationId } from './financialParse'
import { emptyFinancialTotals, sumFinancialLocationTotals } from './financialMoneyFold'
import { loadFinancialRollupTree } from './financialRollup'
import {
  assembleFinancialDailySeries,
  foldLocationInstantCents,
  headingTimeZone,
  type LocationDayFold,
  type LocationInstantCents,
} from './financialDaily'
import {
  emptyLedgerResponse,
  listFinancialLedger,
  type FinancialLedgerPage,
} from './financialLedgers'
import {
  emptyOpportunityVisitResponse,
  foldOpportunityVisitsByLocation,
  listOpportunityVisits,
  type FinancialOpportunityVisitPage,
} from './financialOpportunityVisits'
import {
  emptyWorklistResponse,
  listFinancialWorklist,
  type FinancialWorklistPage,
} from './financialWorklists'
import { currentMonthWindow, FINANCIAL_FALLBACK_TIME_ZONE } from './locationMonthWindow'

const EXCLUDED_STATUSES = [...EXCLUDED_INVOICE_STATUSES]
/** Outer collected-family scan admits current-draft invoices; other excluded statuses stay out. */
const FAMILY_SCAN_EXCLUDED_STATUSES = EXCLUDED_STATUSES.filter((status) => status !== 'draft')
const BILLING_QUEUE_STATUSES = [...FINANCIAL_BILLING_QUEUE_STATUSES]
const BILLING_FILE_KINDS = ['sale', 'line_item'] as const

export type FinancialDashboardScope = {
  locationIds?: number[]
}

export type { FinancialLedgerPage, FinancialOpportunityVisitPage, FinancialWorklistPage }

export class FinancialMonthToDateService {
  private readonly rollupService: VcpOrgRollupService

  constructor(
    private readonly dataSource: DataSource,
    rollupService?: VcpOrgRollupService,
  ) {
    this.rollupService = rollupService ?? new VcpOrgRollupService(dataSource)
  }

  async getMonthToDate(
    focusOrgId: number,
    view: FinancialDashboardView,
    opts: FinancialDashboardScope & { asOf?: Date } = {},
  ): Promise<FinancialMonthToDateResponse> {
    const asOf = opts.asOf ?? new Date()
    const catalog = await loadFinancialCatalog(
      this.dataSource,
      this.rollupService,
      focusOrgId,
      asOf,
      opts.locationIds,
    )
    const fallback = currentMonthWindow(asOf, FINANCIAL_FALLBACK_TIME_ZONE)
    if (catalog.orgIds.length === 0 || catalog.locations.length === 0) {
      return {
        view,
        asOf: asOf.toISOString(),
        year: fallback.year,
        month: fallback.month,
        totals: emptyFinancialTotals(),
        locations: [],
        nodes: [],
        daily: [],
        freshness: { lastSyncAt: null, lastBillingImportAt: null, source: 'unknown' },
      }
    }

    const heading = catalogHeadingYearMonth(catalog, fallback)
    const [invoicedFold, collectedFamily, adjustmentFold, deliveredFold, freshness] =
      await Promise.all([
        this.queryLocationDayCents(catalog, 'invoiced'),
        this.queryCollectedFamilyCents(catalog),
        this.queryLocationDayCents(catalog, 'adjustment'),
        this.queryDeliveredDayCents(catalog, asOf),
        this.queryFreshness(catalog.orgIds),
      ])
    const collectedFold = collectedFamily.collected

    const locations: FinancialLocationMoneyRow[] = catalog.locations.map((loc) => ({
      locationSlug: loc.slug,
      locationName: loc.name,
      unattributed: loc.unattributed,
      timeZone: loc.timeZone,
      invoicedCents: centsString(invoicedFold.byLocation.get(loc.id) ?? 0),
      deliveredCents: centsString(deliveredFold.byLocation.get(loc.id) ?? 0),
      deliveredUnverifiedCents: centsString(deliveredFold.byLocationUnverified.get(loc.id) ?? 0),
      collectedCents: centsString(collectedFold.byLocation.get(loc.id) ?? 0),
      adjustmentCents: centsString(adjustmentFold.byLocation.get(loc.id) ?? 0),
    }))

    const moneyByLocationId = new Map<number, FinancialMonthToDateTotals>()
    for (let i = 0; i < catalog.locations.length; i++) {
      const loc = catalog.locations[i]
      const row = locations[i]
      if (loc == null || row == null) continue
      moneyByLocationId.set(loc.id, {
        invoicedCents: row.invoicedCents,
        deliveredCents: row.deliveredCents,
        deliveredUnverifiedCents: row.deliveredUnverifiedCents,
        collectedCents: row.collectedCents,
        adjustmentCents: row.adjustmentCents,
        draftPaymentsCents: '0',
        refundsCents: '0',
      })
    }
    const nodes = await loadFinancialRollupTree(
      this.dataSource,
      focusOrgId,
      catalog,
      moneyByLocationId,
    )

    const daily = assembleFinancialDailySeries({
      year: heading.year,
      month: heading.month,
      asOf,
      headingTimeZone: headingTimeZone(catalog),
      invoiced: invoicedFold.byDay,
      delivered: deliveredFold.byDay,
      unverified: deliveredFold.byDayUnverified,
      collected: collectedFold.byDay,
      adjustment: adjustmentFold.byDay,
    })

    return {
      view,
      asOf: asOf.toISOString(),
      year: heading.year,
      month: heading.month,
      totals: {
        ...sumFinancialLocationTotals(locations),
        draftPaymentsCents: centsString(sumFoldByCatalog(collectedFamily.draftPayments, catalog)),
        refundsCents: centsString(sumFoldByCatalog(collectedFamily.refunds, catalog)),
      },
      locations,
      nodes,
      daily,
      freshness,
    }
  }

  async getForecast(
    focusOrgId: number,
    view: FinancialDashboardView,
    opts: FinancialDashboardScope & { asOf?: Date } = {},
  ): Promise<FinancialForecastResponse> {
    const asOf = opts.asOf ?? new Date()
    const catalog = await loadFinancialCatalog(
      this.dataSource,
      this.rollupService,
      focusOrgId,
      asOf,
      opts.locationIds,
    )
    if (catalog.orgIds.length === 0 || catalog.locations.length === 0) {
      return {
        view,
        asOf: asOf.toISOString(),
        opportunityVisits: [],
        billingQueue: [],
        upcomingInvoiced: [],
      }
    }
    const [opportunityVisits, billingQueue, upcomingInvoiced] = await Promise.all([
      this.queryOpportunityVisits(catalog, asOf),
      this.queryBillingQueue(catalog),
      this.queryUpcomingInvoiced(catalog),
    ])
    return { view, asOf: asOf.toISOString(), opportunityVisits, billingQueue, upcomingInvoiced }
  }

  async getWorklist(
    focusOrgId: number,
    view: FinancialDashboardView,
    appBaseUrl: string,
    page: FinancialWorklistPage,
    opts: FinancialDashboardScope & { asOf?: Date } = {},
  ): Promise<FinancialWorklistResponse> {
    const asOf = opts.asOf ?? new Date()
    const catalog = await loadFinancialCatalog(
      this.dataSource,
      this.rollupService,
      focusOrgId,
      asOf,
      opts.locationIds,
    )
    if (catalog.orgIds.length === 0 || catalog.locations.length === 0) {
      return emptyWorklistResponse(view, page)
    }
    return listFinancialWorklist(this.dataSource, catalog, appBaseUrl, page, asOf, view)
  }

  async getLedger(
    focusOrgId: number,
    view: FinancialDashboardView,
    appBaseUrl: string,
    page: FinancialLedgerPage,
    opts: FinancialDashboardScope & { asOf?: Date } = {},
  ): Promise<FinancialLedgerResponse> {
    const asOf = opts.asOf ?? new Date()
    const catalog = await loadFinancialCatalog(
      this.dataSource,
      this.rollupService,
      focusOrgId,
      asOf,
      opts.locationIds,
    )
    if (catalog.orgIds.length === 0 || catalog.locations.length === 0) {
      return emptyLedgerResponse(view, page)
    }
    return listFinancialLedger(this.dataSource, catalog, appBaseUrl, page, asOf, view)
  }

  async getOpportunityVisits(
    focusOrgId: number,
    view: FinancialDashboardView,
    appBaseUrl: string,
    page: FinancialOpportunityVisitPage,
    opts: FinancialDashboardScope & { asOf?: Date } = {},
  ): Promise<FinancialOpportunityVisitResponse> {
    const asOf = opts.asOf ?? new Date()
    const catalog = await loadFinancialCatalog(
      this.dataSource,
      this.rollupService,
      focusOrgId,
      asOf,
      opts.locationIds,
    )
    if (catalog.orgIds.length === 0 || catalog.locations.length === 0) {
      return emptyOpportunityVisitResponse(view, page)
    }
    return listOpportunityVisits(this.dataSource, catalog, appBaseUrl, page, asOf, view)
  }

  private async queryCollectedFamilyCents(catalog: FinancialCatalog) {
    const locSql = 'COALESCE(payment.location_id, invoice.location_id, 0)'
    const instantSql = 'payment.paid_at'
    const window = locationInstantWindowOr(locSql, instantSql, catalog, 'col', 'civilThroughAsOf')
    const liveInvoice =
      '(payment.invoice_id IS NULL OR (invoice.deactivated_at IS NULL AND (invoice.status IS NULL OR invoice.status NOT IN (:...excludedStatuses))))'
    const signed = billingTransactionSignedCentsSql('payment')
    const inbound = billingInboundCentsSql('payment')
    const refundOutflow = billingRefundOutflowCentsSql('payment')
    const rows = await this.dataSource
      .getRepository(CdrPayment)
      .createQueryBuilder('payment')
      .leftJoin(CdrInvoice, 'invoice', 'invoice.id = payment.invoiceId')
      .select(locSql, 'locationId')
      .addSelect(instantSql, 'metricAt')
      .addSelect(
        `COALESCE(SUM(CASE WHEN ${liveInvoice} THEN ${signed} ELSE 0 END), 0)`,
        'collectedCents',
      )
      .addSelect(
        `COALESCE(SUM(CASE WHEN ${liveInvoice} THEN ${refundOutflow} ELSE 0 END), 0)`,
        'refundsCents',
      )
      .addSelect(
        `COALESCE(SUM(CASE WHEN invoice.deactivated_at IS NULL AND invoice.status = :draftStatus THEN ${inbound} ELSE 0 END), 0)`,
        'draftPaymentsCents',
      )
      .where('payment.orgId IN (:...orgIds)', { orgIds: catalog.orgIds })
      .andWhere('payment.deactivatedAt IS NULL')
      .andWhere('payment.paid_at IS NOT NULL')
      .andWhere(window.sql, window.params)
      .andWhere(
        '(payment.invoiceId IS NULL OR (invoice.deactivatedAt IS NULL AND (invoice.status IS NULL OR invoice.status NOT IN (:...scanExcludedStatuses))))',
        {
          draftStatus: 'draft',
          excludedStatuses: EXCLUDED_STATUSES,
          scanExcludedStatuses: FAMILY_SCAN_EXCLUDED_STATUSES,
        },
      )
      .andWhere(`${locSql} IN (:...locationIds)`, { locationIds: catalog.locationIds })
      .groupBy('payment.location_id')
      .addGroupBy('invoice.location_id')
      .addGroupBy(instantSql)
      .getRawMany<{
        locationId: string | number | null
        metricAt: Date | string | null
        collectedCents: string | number | null
        refundsCents: string | number | null
        draftPaymentsCents: string | number | null
      }>()
    return {
      collected: foldLocationInstantCents(
        toInstantRows(
          rows.map((row) => ({
            locationId: row.locationId,
            metricAt: row.metricAt,
            cents: row.collectedCents,
          })),
          'civil',
        ),
        catalog,
      ),
      refunds: foldLocationInstantCents(
        toInstantRows(
          rows.map((row) => ({
            locationId: row.locationId,
            metricAt: row.metricAt,
            cents: row.refundsCents,
          })),
          'civil',
        ),
        catalog,
      ),
      draftPayments: foldLocationInstantCents(
        toInstantRows(
          rows.map((row) => ({
            locationId: row.locationId,
            metricAt: row.metricAt,
            cents: row.draftPaymentsCents,
          })),
          'civil',
        ),
        catalog,
      ),
    }
  }

  private async queryLocationDayCents(
    catalog: FinancialCatalog,
    kind: 'invoiced' | 'adjustment',
  ) {
    if (kind === 'invoiced') {
      const locSql = attributedLocationSql('invoice.location_id')
      const instantSql = 'invoice.issued_at'
      const window = locationInstantWindowOr(locSql, instantSql, catalog, 'inv', 'civilThroughAsOf')
      const rows = await this.dataSource
        .getRepository(CdrLineItem)
        .createQueryBuilder('line')
        .innerJoin(CdrInvoice, 'invoice', 'invoice.id = line.invoiceId')
        .select(locSql, 'locationId')
        .addSelect(instantSql, 'metricAt')
        .addSelect('COALESCE(SUM(CAST(line.total_amount_cents AS SIGNED)), 0)', 'cents')
        .where('invoice.orgId IN (:...orgIds)', { orgIds: catalog.orgIds })
        .andWhere('line.deactivatedAt IS NULL')
        .andWhere('invoice.deactivatedAt IS NULL')
        .andWhere('(invoice.status IS NULL OR invoice.status NOT IN (:...excludedStatuses))', {
          excludedStatuses: EXCLUDED_STATUSES,
        })
        .andWhere('invoice.issued_at IS NOT NULL')
        .andWhere(window.sql, window.params)
        .andWhere(`${locSql} IN (:...locationIds)`, { locationIds: catalog.locationIds })
        .groupBy('invoice.location_id')
        .addGroupBy(instantSql)
        .getRawMany<{
          locationId: string | number | null
          metricAt: Date | string | null
          cents: string | number | null
        }>()
      return foldLocationInstantCents(toInstantRows(rows, 'civil'), catalog)
    }

    const locSql = 'COALESCE(adj.location_id, invoice.location_id, 0)'
    const instantSql = 'adj.adjusted_at'
    const window = locationInstantWindowOr(locSql, instantSql, catalog, 'adj', 'civilThroughAsOf')
    const rows = await this.dataSource
      .getRepository(CdrAdjustment)
      .createQueryBuilder('adj')
      .leftJoin(CdrInvoice, 'invoice', 'invoice.id = adj.invoiceId')
      .select(locSql, 'locationId')
      .addSelect(instantSql, 'metricAt')
      .addSelect('COALESCE(SUM(CAST(adj.amount_cents AS SIGNED)), 0)', 'cents')
      .where('adj.orgId IN (:...orgIds)', { orgIds: catalog.orgIds })
      .andWhere('adj.deactivatedAt IS NULL')
      .andWhere('adj.adjusted_at IS NOT NULL')
      .andWhere(window.sql, window.params)
      .andWhere(
        '(adj.invoiceId IS NULL OR (invoice.deactivatedAt IS NULL AND (invoice.status IS NULL OR invoice.status NOT IN (:...excludedStatuses))))',
        { excludedStatuses: EXCLUDED_STATUSES },
      )
      .andWhere(`${locSql} IN (:...locationIds)`, { locationIds: catalog.locationIds })
      .groupBy('adj.location_id')
      .addGroupBy('invoice.location_id')
      .addGroupBy(instantSql)
      .getRawMany<{
        locationId: string | number | null
        metricAt: Date | string | null
        cents: string | number | null
      }>()
    return foldLocationInstantCents(toInstantRows(rows, 'civil'), catalog)
  }

  private async queryDeliveredDayCents(catalog: FinancialCatalog, asOf: Date) {
    const locSql = attributedLocationSql('invoice.locationId')
    const instantSql = financialDeliveredInstantSql()
    const dayModeSql = financialDeliveredDayModeSql()
    const deviceWindow = locationInstantWindowOr(
      locSql,
      'line.deliveredAt',
      catalog,
      'delDev',
      'civilThroughAsOf',
    )
    const serviceWindow = locationServiceDeliveredWindowOr(locSql, catalog, asOf, 'delSvc')
    const unverifiedWindow = locationInstantWindowOr(
      locSql,
      'invoice.issuedAt',
      catalog,
      'delUnv',
      'civilThroughAsOf',
    )
    const whereSql = financialDeliveredCandidateSql({
      deviceWindow,
      serviceWindow,
      unverifiedWindow,
    })
    const unverifiedCase = financialDeliveredUnverifiedCaseSql(unverifiedWindow)
    const rows = await this.dataSource
      .getRepository(CdrLineItem)
      .createQueryBuilder('line')
      .innerJoin(CdrInvoice, 'invoice', 'invoice.id = line.invoiceId')
      .leftJoin(CdrVisit, 'visit', 'visit.id = invoice.visitId AND visit.deactivatedAt IS NULL')
      .select(locSql, 'locationId')
      .addSelect(instantSql, 'metricAt')
      .addSelect(dayModeSql, 'dayMode')
      .addSelect('COALESCE(SUM(CAST(line.totalAmountCents AS SIGNED)), 0)', 'cents')
      .addSelect(`COALESCE(SUM(${unverifiedCase}), 0)`, 'unverifiedCents')
      .where('invoice.orgId IN (:...orgIds)', { orgIds: catalog.orgIds })
      .andWhere('line.deactivatedAt IS NULL')
      .andWhere('invoice.deactivatedAt IS NULL')
      .andWhere('(invoice.status IS NULL OR invoice.status NOT IN (:...excludedStatuses))', {
        excludedStatuses: EXCLUDED_STATUSES,
      })
      .andWhere(`${locSql} IN (:...locationIds)`, { locationIds: catalog.locationIds })
      .andWhere(whereSql, {
        deviceCodes: FINANCIAL_DELIVERED_DEVICE_CODES,
        ...deviceWindow.params,
        ...serviceWindow.params,
        ...unverifiedWindow.params,
      })
      .setParameters({
        deviceCodes: FINANCIAL_DELIVERED_DEVICE_CODES,
        ...deviceWindow.params,
        ...serviceWindow.params,
        ...unverifiedWindow.params,
      })
      .groupBy(locSql)
      .addGroupBy(instantSql)
      .addGroupBy(dayModeSql)
      .getRawMany<{
        locationId: string | number | null
        metricAt: Date | string | null
        dayMode: string | null
        cents: string | number | null
        unverifiedCents: string | number | null
      }>()

    const instants: LocationInstantCents[] = []
    for (const row of rows) {
      const instant = asDate(row.metricAt)
      if (instant == null) continue
      instants.push({
        locationId: asLocationId(row.locationId),
        instant,
        cents: parseCents(row.cents),
        unverifiedCents: parseCents(row.unverifiedCents),
        dayMode: row.dayMode === 'civil' ? 'civil' : 'instant',
      })
    }
    return foldLocationInstantCents(instants, catalog)
  }

  private async queryFreshness(orgIds: number[]): Promise<FinancialFreshness> {
    const connections = await this.dataSource.getRepository(OrgEhrConnection).find({
      where: { orgId: In(orgIds) },
      select: ['orgId', 'lastSyncAt'],
    })
    let lastSyncAt: Date | null = null
    for (const c of connections) {
      if (c.lastSyncAt == null) continue
      if (lastSyncAt == null || c.lastSyncAt.getTime() > lastSyncAt.getTime()) {
        lastSyncAt = c.lastSyncAt
      }
    }

    const orgs = await this.dataSource.getRepository(Org).find({
      where: { id: In(orgIds) },
      select: ['id', 'ehrPracticeId'],
    })
    const practiceIds = orgs
      .map((o) => o.ehrPracticeId)
      .filter((id): id is string => id != null && id.length > 0)

    let lastBillingImportAt: Date | null = null
    if (practiceIds.length > 0) {
      const fileRow = await this.dataSource
        .getRepository(CdrInboundFile)
        .createQueryBuilder('f')
        .select('MAX(f.importedAt)', 'importedAt')
        .where('f.sunoPracticeId IN (:...practiceIds)', { practiceIds })
        .andWhere('f.kind IN (:...kinds)', { kinds: [...BILLING_FILE_KINDS] })
        .andWhere('f.importStatus = :consumed', { consumed: 'consumed' })
        .getRawOne<{ importedAt: Date | string | null }>()
      lastBillingImportAt = asDate(fileRow?.importedAt ?? null)
    }

    const syncMs = lastSyncAt?.getTime() ?? 0
    const billingMs = lastBillingImportAt?.getTime() ?? 0
    let source: FinancialFreshness['source'] = 'unknown'
    if (billingMs > 0 && billingMs >= syncMs) source = 'billing_file'
    else if (syncMs > 0) source = 'harvest'

    return {
      lastSyncAt: lastSyncAt?.toISOString() ?? null,
      lastBillingImportAt: lastBillingImportAt?.toISOString() ?? null,
      source,
    }
  }

  private async queryOpportunityVisits(
    catalog: FinancialCatalog,
    asOf: Date,
  ): Promise<FinancialForecastResponse['opportunityVisits']> {
    const locSql = attributedLocationSql('visit.locationId')
    const window = locationInstantWindowOr(locSql, 'visit.scheduledAt', catalog, 'oppFcst')
    const qb = this.dataSource
      .getRepository(CdrVisit)
      .createQueryBuilder('visit')
      .leftJoin(
        CdrInvoice,
        'invoice',
        'invoice.visitId = visit.id AND invoice.deactivatedAt IS NULL AND (invoice.status IS NULL OR invoice.status NOT IN (:...excludedStatuses))',
        { excludedStatuses: EXCLUDED_STATUSES },
      )
      .leftJoin(CdrLineItem, 'line', 'line.invoiceId = invoice.id AND line.deactivatedAt IS NULL')
      .leftJoin(
        CdrAppointmentType,
        'apt',
        'apt.id = visit.appointmentTypeId AND apt.orgId = visit.orgId AND apt.deactivatedAt IS NULL',
      )
      .select(locSql, 'locationId')
      .addSelect('COUNT(DISTINCT visit.id)', 'visitCount')
      .addSelect('COALESCE(SUM(CAST(line.totalAmountCents AS SIGNED)), 0)', 'cents')
      .where('visit.orgId IN (:...orgIds)', { orgIds: catalog.orgIds })
      .andWhere('visit.deactivatedAt IS NULL')
      .andWhere('visit.scheduledAt IS NOT NULL')
      .andWhere('visit.scheduledAt >= :asOf', { asOf })
      .andWhere(window.sql, window.params)
      .andWhere(`${locSql} IN (:...locationIds)`, { locationIds: catalog.locationIds })
    applyFinancialForecastOpportunityWhere(qb)
    const rows = await qb.groupBy(locSql).getRawMany<{
      locationId: string | number | null
      visitCount: string | number
      cents: string | number | null
    }>()

    const folded = foldOpportunityVisitsByLocation(
      rows.map((row) => ({
        locationId: asLocationId(row.locationId),
        visitCount: parseCents(row.visitCount),
        invoicedCents: parseCents(row.cents),
      })),
    )
    const meta = new Map(catalog.locations.map((l) => [l.id, l]))
    return folded
      .map((row) => {
        const loc = meta.get(row.locationId)
        return {
          locationSlug: loc?.slug ?? null,
          locationName: loc?.name ?? 'Unattributed',
          unattributed: loc?.unattributed ?? row.locationId === UNATTRIBUTED_LOCATION_ID,
          visitCount: row.visitCount,
          invoicedCents: centsString(row.invoicedCents),
        }
      })
      .sort((a, b) => a.locationName.localeCompare(b.locationName))
  }

  private async queryUpcomingInvoiced(
    catalog: FinancialCatalog,
  ): Promise<FinancialForecastResponse['upcomingInvoiced']> {
    const locSql = attributedLocationSql('invoice.locationId')
    const window = locationInstantWindowOr(
      locSql,
      'invoice.issuedAt',
      catalog,
      'ledUpFcst',
      'civilUpcoming',
    )
    const rows = await this.dataSource
      .getRepository(CdrLineItem)
      .createQueryBuilder('line')
      .innerJoin(CdrInvoice, 'invoice', 'invoice.id = line.invoiceId')
      .select(locSql, 'locationId')
      .addSelect('COUNT(DISTINCT invoice.id)', 'invoiceCount')
      .addSelect('COALESCE(SUM(CAST(line.totalAmountCents AS SIGNED)), 0)', 'cents')
      .where('invoice.orgId IN (:...orgIds)', { orgIds: catalog.orgIds })
      .andWhere('line.deactivatedAt IS NULL')
      .andWhere('invoice.deactivatedAt IS NULL')
      .andWhere('(invoice.status IS NULL OR invoice.status NOT IN (:...excludedStatuses))', {
        excludedStatuses: EXCLUDED_STATUSES,
      })
      .andWhere('invoice.issuedAt IS NOT NULL')
      .andWhere(window.sql, window.params)
      .andWhere(`${locSql} IN (:...locationIds)`, { locationIds: catalog.locationIds })
      .groupBy(locSql)
      .getRawMany<{
        locationId: string | number | null
        invoiceCount: string | number
        cents: string | number | null
      }>()
    const meta = new Map(catalog.locations.map((l) => [l.id, l]))
    return rows
      .map((row) => {
        const locationId = asLocationId(row.locationId)
        const loc = meta.get(locationId)
        return {
          locationSlug: loc?.slug ?? null,
          locationName: loc?.name ?? 'Unattributed',
          unattributed: loc?.unattributed ?? locationId === UNATTRIBUTED_LOCATION_ID,
          invoiceCount: parseCents(row.invoiceCount),
          invoicedCents: centsString(parseCents(row.cents)),
        }
      })
      .sort((a, b) => a.locationName.localeCompare(b.locationName))
  }

  private async queryBillingQueue(
    catalog: FinancialCatalog,
  ): Promise<FinancialForecastResponse['billingQueue']> {
    const locSql = attributedLocationSql('invoice.locationId')
    const rows = await this.dataSource
      .getRepository(CdrInvoice)
      .createQueryBuilder('invoice')
      .leftJoin(CdrLineItem, 'line', 'line.invoiceId = invoice.id AND line.deactivatedAt IS NULL')
      .select(locSql, 'locationId')
      .addSelect('invoice.id', 'invoiceId')
      .addSelect('invoice.status', 'status')
      .addSelect('COALESCE(SUM(CAST(line.totalAmountCents AS SIGNED)), 0)', 'cents')
      .where('invoice.orgId IN (:...orgIds)', { orgIds: catalog.orgIds })
      .andWhere('invoice.deactivatedAt IS NULL')
      .andWhere('invoice.status IN (:...queueStatuses)', { queueStatuses: BILLING_QUEUE_STATUSES })
      .andWhere(`${locSql} IN (:...locationIds)`, { locationIds: catalog.locationIds })
      .groupBy(locSql)
      .addGroupBy('invoice.id')
      .addGroupBy('invoice.status')
      .getRawMany<{
        locationId: string | number | null
        invoiceId: string
        status: string | null
        cents: string | number | null
      }>()

    const folded = foldBillingQueueByLocation(
      rows.map((row) => ({
        locationId: asLocationId(row.locationId),
        invoiceId: String(row.invoiceId),
        status: row.status,
        cents: parseCents(row.cents),
      })),
    )
    const meta = new Map(catalog.locations.map((l) => [l.id, l]))
    return folded
      .map((row) => {
        const loc = meta.get(row.locationId)
        return {
          locationSlug: loc?.slug ?? null,
          locationName: loc?.name ?? 'Unattributed',
          unattributed: loc?.unattributed ?? row.locationId === UNATTRIBUTED_LOCATION_ID,
          invoiceCount: row.invoiceCount,
          invoicedCents: centsString(row.invoicedCents),
        }
      })
      .sort((a, b) => a.locationName.localeCompare(b.locationName))
  }
}

function sumFoldByCatalog(fold: LocationDayFold, catalog: FinancialCatalog): number {
  let total = 0
  for (const loc of catalog.locations) {
    total += fold.byLocation.get(loc.id) ?? 0
  }
  return total
}

function toInstantRows(
  rows: Array<{
    locationId: string | number | null
    metricAt: Date | string | null
    cents: string | number | null
  }>,
  dayMode: LocationInstantCents['dayMode'] = 'instant',
): LocationInstantCents[] {
  const out: LocationInstantCents[] = []
  for (const row of rows) {
    const instant = asDate(row.metricAt)
    if (instant == null) continue
    out.push({
      locationId: asLocationId(row.locationId),
      instant,
      cents: parseCents(row.cents),
      dayMode,
    })
  }
  return out
}

export function createFinancialMonthToDateService(
  dataSource: DataSource,
): FinancialMonthToDateService {
  return new FinancialMonthToDateService(dataSource)
}
