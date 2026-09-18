import type { DataSource } from 'typeorm'
import {
  FINANCIAL_BILLING_QUEUE_STATUSES,
  type FinancialDashboardView,
  type FinancialLedgerChild,
  type FinancialLedgerKind,
  type FinancialLedgerResponse,
  type FinancialLedgerRow,
  type ListSortOrder,
} from '@quiver/types'
import { CdrAdjustment } from '../../entities/CdrAdjustment'
import { CdrInvoice } from '../../entities/CdrInvoice'
import { CdrLineItem } from '../../entities/CdrLineItem'
import { CdrPatient } from '../../entities/CdrPatient'
import { CdrPayment } from '../../entities/CdrPayment'
import { CdrVisit } from '../../entities/CdrVisit'
import {
  billingInboundCentsSql,
  billingRefundOutflowCentsSql,
  billingTransactionSignedCentsSql,
} from '../cdr/billingTransactionSignedCents'
import { attributedLocationSql, UNATTRIBUTED_LOCATION_ID } from '../vcp/vcpAttributedLocation'
import { EXCLUDED_INVOICE_STATUSES } from '../vcp/vcpPlannerInvoiceWindow'
import { offsetSkip } from '../../util/offsetListQuery'
import {
  FINANCIAL_DELIVERED_DEVICE_CODES,
  financialDeliveredCandidateSql,
  financialDeliveredInstantSql,
} from './deliveredClassification'
import type { FinancialCatalog } from './financialCatalog'
import { centsString, parseCents } from './financialCents'
import {
  locationInstantWindowOr,
  locationServiceDeliveredWindowOr,
} from './financialLocationPredicates'
import type { FinancialWindowKind } from './financialCatalog'
import { asDate, asLocationId } from './financialParse'
import { sunoPatientUrl } from './financialSunoLinks'

const EXCLUDED_STATUSES = [...EXCLUDED_INVOICE_STATUSES]
const BILLING_QUEUE_STATUSES = [...FINANCIAL_BILLING_QUEUE_STATUSES]

export type FinancialLedgerPage = {
  kind: FinancialLedgerKind
  page: number
  pageSize: number
  order: ListSortOrder
  all?: boolean
}

type NameRow = {
  displayFullName: string | null
  givenName: string | null
  familyName: string | null
}

type GroupRaw = {
  invoiceId: string | number | null
  invoiceSlug: string | null
  invoiceEhrId: string | null
  paymentSlug: string | null
  paymentId: string | number | null
  paymentEhrId: string | null
  patientSlug: string
  displayFullName: string | null
  givenName: string | null
  familyName: string | null
  patientEhrId: string | null
  locationId: string | number | null
  cents: string | number | null
  issuedAt: Date | string | null
  metricAt: Date | string | null
}

function patientDisplayName(row: NameRow): string | null {
  if (row.displayFullName != null && row.displayFullName.trim().length > 0) {
    return row.displayFullName.trim()
  }
  const parts = [row.givenName, row.familyName].filter(
    (p): p is string => p != null && p.trim().length > 0,
  )
  return parts.length > 0 ? parts.join(' ') : null
}

function parseCount(value: string | number | null | undefined): number {
  const n = Number.parseInt(String(value ?? 0), 10)
  return Number.isFinite(n) ? n : 0
}

export function emptyLedgerResponse(
  view: FinancialDashboardView,
  page: FinancialLedgerPage,
): FinancialLedgerResponse {
  return {
    view,
    kind: page.kind,
    items: [],
    page: page.all === true ? 1 : page.page,
    pageSize: page.all === true ? 0 : page.pageSize,
    total: 0,
  }
}

function ledgerResponse(
  view: FinancialDashboardView,
  page: FinancialLedgerPage,
  items: FinancialLedgerRow[],
  total: number,
): FinancialLedgerResponse {
  return {
    view,
    kind: page.kind,
    items,
    page: page.all === true ? 1 : page.page,
    pageSize: page.all === true ? total : page.pageSize,
    total,
  }
}

function applyLedgerPaging<T extends { skip: (n: number) => T; take: (n: number) => T }>(
  qb: T,
  page: FinancialLedgerPage,
): T {
  if (page.all === true) return qb
  return qb.skip(offsetSkip(page.page, page.pageSize)).take(page.pageSize)
}

function invoiceActiveSql(): string {
  return '(invoice.deactivatedAt IS NULL AND (invoice.status IS NULL OR invoice.status NOT IN (:...excludedStatuses)))'
}

export async function listFinancialLedger(
  dataSource: DataSource,
  catalog: FinancialCatalog,
  appBaseUrl: string,
  page: FinancialLedgerPage,
  asOf: Date,
  view: FinancialDashboardView,
): Promise<FinancialLedgerResponse> {
  switch (page.kind) {
    case 'invoiced':
      return listIssuedAtLedger(dataSource, catalog, appBaseUrl, page, view, {
        windowKind: 'civilThroughAsOf',
        prefix: 'ledInv',
        childKind: 'invoiced',
      })
    case 'upcoming-invoiced':
      return listIssuedAtLedger(dataSource, catalog, appBaseUrl, page, view, {
        windowKind: 'civilUpcoming',
        prefix: 'ledUp',
        childKind: 'upcoming-invoiced',
      })
    case 'delivered':
      return listDeliveredLedger(dataSource, catalog, appBaseUrl, page, asOf, view)
    case 'billing-queue':
      return listBillingQueueLedger(dataSource, catalog, appBaseUrl, page, view)
    case 'collected':
      return listCollectedLedger(dataSource, catalog, appBaseUrl, page, view, 'collected')
    case 'draft-payments':
      return listCollectedLedger(dataSource, catalog, appBaseUrl, page, view, 'draft-payments')
    case 'refunds':
      return listCollectedLedger(dataSource, catalog, appBaseUrl, page, view, 'refunds')
    default: {
      const _exhaustive: never = page.kind
      return _exhaustive
    }
  }
}

export async function listInvoicedLedger(
  dataSource: DataSource,
  catalog: FinancialCatalog,
  appBaseUrl: string,
  page: FinancialLedgerPage,
  view: FinancialDashboardView,
): Promise<FinancialLedgerResponse> {
  return listIssuedAtLedger(dataSource, catalog, appBaseUrl, page, view, {
    windowKind: 'civilThroughAsOf',
    prefix: 'ledInv',
    childKind: 'invoiced',
  })
}

async function listIssuedAtLedger(
  dataSource: DataSource,
  catalog: FinancialCatalog,
  appBaseUrl: string,
  page: FinancialLedgerPage,
  view: FinancialDashboardView,
  opts: {
    windowKind: Extract<FinancialWindowKind, 'civilThroughAsOf' | 'civilUpcoming'>
    prefix: string
    childKind: 'invoiced' | 'upcoming-invoiced'
  },
): Promise<FinancialLedgerResponse> {
  const locSql = attributedLocationSql('invoice.locationId')
  const window = locationInstantWindowOr(
    locSql,
    'invoice.issuedAt',
    catalog,
    opts.prefix,
    opts.windowKind,
  )
  const countQb = dataSource
    .getRepository(CdrLineItem)
    .createQueryBuilder('line')
    .innerJoin(CdrInvoice, 'invoice', 'invoice.id = line.invoiceId')
    .where('invoice.orgId IN (:...orgIds)', { orgIds: catalog.orgIds })
    .andWhere('line.deactivatedAt IS NULL')
    .andWhere(invoiceActiveSql(), { excludedStatuses: EXCLUDED_STATUSES })
    .andWhere('invoice.issuedAt IS NOT NULL')
    .andWhere(window.sql, window.params)
    .andWhere(`${locSql} IN (:...locationIds)`, { locationIds: catalog.locationIds })
  const total = parseCount(
    (await countQb.select('COUNT(DISTINCT invoice.id)', 'cnt').getRawOne<{ cnt: string | number | null }>())
      ?.cnt,
  )

  const rawQb = dataSource
    .getRepository(CdrLineItem)
    .createQueryBuilder('line')
    .innerJoin(CdrInvoice, 'invoice', 'invoice.id = line.invoiceId')
    .innerJoin(CdrPatient, 'patient', 'patient.id = invoice.patientId')
    .select('invoice.id', 'invoiceId')
    .addSelect('invoice.slug', 'invoiceSlug')
    .addSelect('MAX(invoice.ehr_id)', 'invoiceEhrId')
    .addSelect('patient.slug', 'patientSlug')
    .addSelect('patient.displayFullName', 'displayFullName')
    .addSelect('patient.givenName', 'givenName')
    .addSelect('patient.familyName', 'familyName')
    .addSelect('patient.ehrId', 'patientEhrId')
    .addSelect(locSql, 'locationId')
    .addSelect('COALESCE(SUM(CAST(line.totalAmountCents AS SIGNED)), 0)', 'cents')
    .addSelect('MIN(invoice.issued_at)', 'issuedAt')
    .addSelect('MIN(invoice.issued_at)', 'metricAt')
    .where('invoice.orgId IN (:...orgIds)', { orgIds: catalog.orgIds })
    .andWhere('line.deactivatedAt IS NULL')
    .andWhere(invoiceActiveSql(), { excludedStatuses: EXCLUDED_STATUSES })
    .andWhere('invoice.issuedAt IS NOT NULL')
    .andWhere(window.sql, window.params)
    .andWhere(`${locSql} IN (:...locationIds)`, { locationIds: catalog.locationIds })
    .groupBy('invoice.id')
    .addGroupBy('patient.id')
    .orderBy('COALESCE(SUM(CAST(line.totalAmountCents AS SIGNED)), 0)', page.order)
    .addOrderBy('invoice.id', page.order)
  const raw = await applyLedgerPaging(rawQb, page).getRawMany<GroupRaw>()

  const invoiceIds = raw.map((row) => String(row.invoiceId)).filter((id) => id !== 'null')
  const [childrenByInvoice, related] = await Promise.all([
    loadLineChildren(dataSource, catalog, invoiceIds, opts.childKind),
    loadRelatedThisMonth(dataSource, catalog, invoiceIds),
  ])
  return ledgerResponse(
    view,
    page,
    mapInvoiceGroups(raw, catalog, appBaseUrl, childrenByInvoice, related),
    total,
  )
}

export async function listBillingQueueLedger(
  dataSource: DataSource,
  catalog: FinancialCatalog,
  appBaseUrl: string,
  page: FinancialLedgerPage,
  view: FinancialDashboardView,
): Promise<FinancialLedgerResponse> {
  const locSql = attributedLocationSql('invoice.locationId')
  const queueWhere = {
    orgIds: catalog.orgIds,
    locationIds: catalog.locationIds,
    queueStatuses: BILLING_QUEUE_STATUSES,
  }

  const countQb = dataSource
    .getRepository(CdrInvoice)
    .createQueryBuilder('invoice')
    .where('invoice.orgId IN (:...orgIds)', { orgIds: catalog.orgIds })
    .andWhere('invoice.deactivatedAt IS NULL')
    .andWhere('invoice.status IN (:...queueStatuses)', { queueStatuses: BILLING_QUEUE_STATUSES })
    .andWhere(`${locSql} IN (:...locationIds)`, { locationIds: catalog.locationIds })
  const total = parseCount(
    (await countQb.select('COUNT(DISTINCT invoice.id)', 'cnt').getRawOne<{ cnt: string | number | null }>())
      ?.cnt,
  )

  const rawQb = dataSource
    .getRepository(CdrInvoice)
    .createQueryBuilder('invoice')
    .leftJoin(CdrLineItem, 'line', 'line.invoiceId = invoice.id AND line.deactivatedAt IS NULL')
    .innerJoin(CdrPatient, 'patient', 'patient.id = invoice.patientId')
    .select('invoice.id', 'invoiceId')
    .addSelect('invoice.slug', 'invoiceSlug')
    .addSelect('MAX(invoice.ehr_id)', 'invoiceEhrId')
    .addSelect('patient.slug', 'patientSlug')
    .addSelect('patient.displayFullName', 'displayFullName')
    .addSelect('patient.givenName', 'givenName')
    .addSelect('patient.familyName', 'familyName')
    .addSelect('patient.ehrId', 'patientEhrId')
    .addSelect(locSql, 'locationId')
    .addSelect('COALESCE(SUM(CAST(line.totalAmountCents AS SIGNED)), 0)', 'cents')
    .addSelect('MIN(invoice.issued_at)', 'issuedAt')
    .addSelect('MIN(invoice.issued_at)', 'metricAt')
    .where('invoice.orgId IN (:...orgIds)', queueWhere)
    .andWhere('invoice.deactivatedAt IS NULL')
    .andWhere('invoice.status IN (:...queueStatuses)', queueWhere)
    .andWhere(`${locSql} IN (:...locationIds)`, queueWhere)
    .groupBy('invoice.id')
    .addGroupBy('patient.id')
    .orderBy('COALESCE(SUM(CAST(line.totalAmountCents AS SIGNED)), 0)', page.order)
    .addOrderBy('invoice.id', page.order)
  const raw = await applyLedgerPaging(rawQb, page).getRawMany<GroupRaw>()

  const invoiceIds = raw.map((row) => String(row.invoiceId)).filter((id) => id !== 'null')
  const [childrenByInvoice, related] = await Promise.all([
    loadLineChildren(dataSource, catalog, invoiceIds, 'billing-queue'),
    loadRelatedThisMonth(dataSource, catalog, invoiceIds),
  ])
  return ledgerResponse(
    view,
    page,
    mapInvoiceGroups(raw, catalog, appBaseUrl, childrenByInvoice, related),
    total,
  )
}

export async function listDeliveredLedger(
  dataSource: DataSource,
  catalog: FinancialCatalog,
  appBaseUrl: string,
  page: FinancialLedgerPage,
  asOf: Date,
  view: FinancialDashboardView,
): Promise<FinancialLedgerResponse> {
  const locSql = attributedLocationSql('invoice.locationId')
  const instantSql = financialDeliveredInstantSql()
  const deviceWindow = locationInstantWindowOr(
    locSql,
    'line.deliveredAt',
    catalog,
    'ledDelDev',
    'civilThroughAsOf',
  )
  const serviceWindow = locationServiceDeliveredWindowOr(locSql, catalog, asOf, 'ledDelSvc')
  const unverifiedWindow = locationInstantWindowOr(
    locSql,
    'invoice.issuedAt',
    catalog,
    'ledDelUnv',
    'civilThroughAsOf',
  )
  const whereSql = financialDeliveredCandidateSql({
    deviceWindow,
    serviceWindow,
    unverifiedWindow,
  })
  const deliveredParams = {
    deviceCodes: FINANCIAL_DELIVERED_DEVICE_CODES,
    excludedStatuses: EXCLUDED_STATUSES,
    ...deviceWindow.params,
    ...serviceWindow.params,
    ...unverifiedWindow.params,
  }

  const countQb = dataSource
    .getRepository(CdrLineItem)
    .createQueryBuilder('line')
    .innerJoin(CdrInvoice, 'invoice', 'invoice.id = line.invoiceId')
    .leftJoin(CdrVisit, 'visit', 'visit.id = invoice.visitId AND visit.deactivatedAt IS NULL')
    .where('invoice.orgId IN (:...orgIds)', { orgIds: catalog.orgIds })
    .andWhere('line.deactivatedAt IS NULL')
    .andWhere(invoiceActiveSql())
    .andWhere(`${locSql} IN (:...locationIds)`, { locationIds: catalog.locationIds })
    .andWhere(whereSql)
    .setParameters({ orgIds: catalog.orgIds, locationIds: catalog.locationIds, ...deliveredParams })
  const total = parseCount(
    (await countQb.select('COUNT(DISTINCT invoice.id)', 'cnt').getRawOne<{ cnt: string | number | null }>())
      ?.cnt,
  )

  const rawQb = dataSource
    .getRepository(CdrLineItem)
    .createQueryBuilder('line')
    .innerJoin(CdrInvoice, 'invoice', 'invoice.id = line.invoiceId')
    .innerJoin(CdrPatient, 'patient', 'patient.id = invoice.patientId')
    .leftJoin(CdrVisit, 'visit', 'visit.id = invoice.visitId AND visit.deactivatedAt IS NULL')
    .select('invoice.id', 'invoiceId')
    .addSelect('invoice.slug', 'invoiceSlug')
    .addSelect('MAX(invoice.ehr_id)', 'invoiceEhrId')
    .addSelect('patient.slug', 'patientSlug')
    .addSelect('patient.displayFullName', 'displayFullName')
    .addSelect('patient.givenName', 'givenName')
    .addSelect('patient.familyName', 'familyName')
    .addSelect('patient.ehrId', 'patientEhrId')
    .addSelect(locSql, 'locationId')
    .addSelect('COALESCE(SUM(CAST(line.totalAmountCents AS SIGNED)), 0)', 'cents')
    .addSelect('MIN(invoice.issued_at)', 'issuedAt')
    .addSelect(`MIN(${instantSql})`, 'metricAt')
    .where('invoice.orgId IN (:...orgIds)', { orgIds: catalog.orgIds })
    .andWhere('line.deactivatedAt IS NULL')
    .andWhere(invoiceActiveSql())
    .andWhere(`${locSql} IN (:...locationIds)`, { locationIds: catalog.locationIds })
    .andWhere(whereSql)
    .setParameters({ orgIds: catalog.orgIds, locationIds: catalog.locationIds, ...deliveredParams })
    .groupBy('invoice.id')
    .addGroupBy('patient.id')
    .orderBy('COALESCE(SUM(CAST(line.totalAmountCents AS SIGNED)), 0)', page.order)
    .addOrderBy('invoice.id', page.order)
  const raw = await applyLedgerPaging(rawQb, page).getRawMany<GroupRaw>()

  const invoiceIds = raw.map((row) => String(row.invoiceId)).filter((id) => id !== 'null')
  const [childrenByInvoice, related] = await Promise.all([
    loadLineChildren(dataSource, catalog, invoiceIds, 'delivered', asOf),
    loadRelatedThisMonth(dataSource, catalog, invoiceIds),
  ])
  return ledgerResponse(
    view,
    page,
    mapInvoiceGroups(raw, catalog, appBaseUrl, childrenByInvoice, related),
    total,
  )
}

type PaymentLedgerMode = 'collected' | 'draft-payments' | 'refunds'

const LIVE_INVOICE_OK =
  '(payment.invoiceId IS NULL OR (invoice.deactivatedAt IS NULL AND (invoice.status IS NULL OR invoice.status NOT IN (:...excludedStatuses))))'
const DRAFT_INVOICE_OK = '(invoice.deactivatedAt IS NULL AND invoice.status = :draftStatus)'

function paymentLedgerSpec(mode: PaymentLedgerMode): {
  prefix: string
  childPrefix: string
  invoiceSql: string
  invoiceParams: Record<string, unknown>
  typeSql: string | null
  sumSql: string
} {
  if (mode === 'draft-payments') {
    return {
      prefix: 'ledDraft',
      childPrefix: 'ledDraftCh',
      invoiceSql: DRAFT_INVOICE_OK,
      invoiceParams: { draftStatus: 'draft' },
      typeSql: "payment.transaction_type IN ('payment', 'credit_payment')",
      sumSql: billingInboundCentsSql('payment'),
    }
  }
  if (mode === 'refunds') {
    return {
      prefix: 'ledRef',
      childPrefix: 'ledRefCh',
      invoiceSql: LIVE_INVOICE_OK,
      invoiceParams: { excludedStatuses: EXCLUDED_STATUSES },
      typeSql: "payment.transaction_type = 'refund'",
      sumSql: billingRefundOutflowCentsSql('payment'),
    }
  }
  return {
    prefix: 'ledCol',
    childPrefix: 'ledColCh',
    invoiceSql: LIVE_INVOICE_OK,
    invoiceParams: { excludedStatuses: EXCLUDED_STATUSES },
    typeSql: null,
    sumSql: billingTransactionSignedCentsSql('payment'),
  }
}

export async function listCollectedLedger(
  dataSource: DataSource,
  catalog: FinancialCatalog,
  appBaseUrl: string,
  page: FinancialLedgerPage,
  view: FinancialDashboardView,
  mode: PaymentLedgerMode = 'collected',
): Promise<FinancialLedgerResponse> {
  const spec = paymentLedgerSpec(mode)
  const locSql = 'COALESCE(payment.location_id, invoice.location_id, 0)'
  const window = locationInstantWindowOr(
    locSql,
    'payment.paidAt',
    catalog,
    spec.prefix,
    'civilThroughAsOf',
  )
  const groupSql =
    "CASE WHEN payment.invoiceId IS NULL THEN CONCAT('p:', payment.id) ELSE CONCAT('i:', invoice.id) END"

  const countQb = dataSource
    .getRepository(CdrPayment)
    .createQueryBuilder('payment')
    .leftJoin(CdrInvoice, 'invoice', 'invoice.id = payment.invoiceId')
    .where('payment.orgId IN (:...orgIds)', { orgIds: catalog.orgIds })
    .andWhere('payment.deactivatedAt IS NULL')
    .andWhere('payment.paidAt IS NOT NULL')
    .andWhere(window.sql, window.params)
    .andWhere(spec.invoiceSql, spec.invoiceParams)
    .andWhere(`${locSql} IN (:...locationIds)`, { locationIds: catalog.locationIds })
  if (spec.typeSql != null) countQb.andWhere(spec.typeSql)
  const total = parseCount(
    (await countQb.select(`COUNT(DISTINCT ${groupSql})`, 'cnt').getRawOne<{ cnt: string | number | null }>())
      ?.cnt,
  )

  const rawQb = dataSource
    .getRepository(CdrPayment)
    .createQueryBuilder('payment')
    .leftJoin(CdrInvoice, 'invoice', 'invoice.id = payment.invoiceId')
    .innerJoin(CdrPatient, 'patient', 'patient.id = payment.patientId')
    .select('invoice.id', 'invoiceId')
    .addSelect('invoice.slug', 'invoiceSlug')
    .addSelect('MAX(invoice.ehr_id)', 'invoiceEhrId')
    .addSelect('MAX(payment.slug)', 'paymentSlug')
    .addSelect('MAX(payment.id)', 'paymentId')
    .addSelect('MAX(payment.ehr_id)', 'paymentEhrId')
    .addSelect('patient.slug', 'patientSlug')
    .addSelect('patient.displayFullName', 'displayFullName')
    .addSelect('patient.givenName', 'givenName')
    .addSelect('patient.familyName', 'familyName')
    .addSelect('patient.ehrId', 'patientEhrId')
    .addSelect(`MAX(${locSql})`, 'locationId')
    .addSelect(`COALESCE(SUM(${spec.sumSql}), 0)`, 'cents')
    .addSelect('MIN(invoice.issued_at)', 'issuedAt')
    .addSelect('MIN(payment.paid_at)', 'metricAt')
    .where('payment.orgId IN (:...orgIds)', { orgIds: catalog.orgIds })
    .andWhere('payment.deactivatedAt IS NULL')
    .andWhere('payment.paid_at IS NOT NULL')
    .andWhere(window.sql, window.params)
    .andWhere(spec.invoiceSql, spec.invoiceParams)
    .andWhere(`${locSql} IN (:...locationIds)`, { locationIds: catalog.locationIds })
  if (spec.typeSql != null) rawQb.andWhere(spec.typeSql)
  rawQb
    .groupBy(groupSql)
    .addGroupBy('patient.id')
    .addGroupBy('invoice.id')
    .addGroupBy('invoice.slug')
    .orderBy(`COALESCE(SUM(${spec.sumSql}), 0)`, page.order)
    .addOrderBy(groupSql, page.order)
  const raw = await applyLedgerPaging(rawQb, page).getRawMany<GroupRaw>()

  const invoiceIds = raw
    .map((row) => (row.invoiceId != null ? String(row.invoiceId) : null))
    .filter((id): id is string => id != null && id !== 'null')
  const paymentIds = raw
    .filter((row) => row.invoiceId == null)
    .map((row) => String(row.paymentId))
    .filter((id) => id !== 'null')
  const [childrenByKey, related] = await Promise.all([
    loadPaymentChildren(dataSource, catalog, invoiceIds, paymentIds, spec),
    loadRelatedThisMonth(dataSource, catalog, invoiceIds, {
      invoiceMode: mode === 'draft-payments' ? 'draft' : 'live',
      paymentSum: mode === 'collected' ? 'signed' : 'inbound',
    }),
  ])

  const meta = new Map(catalog.locations.map((l) => [l.id, l]))
  const items = raw.map((row) => {
    const locationId = asLocationId(row.locationId)
    const loc = meta.get(locationId)
    const invoiceId = row.invoiceId != null ? String(row.invoiceId) : null
    const groupKey = invoiceId != null ? `i:${invoiceId}` : `p:${String(row.paymentId)}`
    const relatedMoney = invoiceId != null ? related.get(invoiceId) : undefined
    const invoiceSlug = row.invoiceSlug
    const slug = invoiceSlug ?? String(row.paymentSlug ?? '')
    const at = asDate(row.metricAt)
    const ehrId = row.invoiceEhrId ?? row.paymentEhrId ?? null
    const issuedAt = asDate(row.issuedAt)
    return {
      slug,
      invoiceSlug,
      ehrId,
      patientSlug: row.patientSlug,
      patientDisplayName: patientDisplayName(row),
      locationSlug: loc?.slug ?? null,
      locationName: loc?.name ?? 'Unattributed',
      unattributed: loc?.unattributed ?? locationId === UNATTRIBUTED_LOCATION_ID,
      amountCents: centsString(parseCents(row.cents)),
      relatedPaymentCents: relatedMoney?.paymentCents ?? '0',
      relatedAdjustmentCents: relatedMoney?.adjustmentCents ?? '0',
      issuedAt: issuedAt?.toISOString() ?? null,
      metricAt: at?.toISOString() ?? null,
      sunoUrl: sunoPatientUrl(appBaseUrl, row.patientEhrId),
      children: childrenByKey.get(groupKey) ?? [],
    }
  })
  return ledgerResponse(view, page, items, total)
}

function mapInvoiceGroups(
  raw: GroupRaw[],
  catalog: FinancialCatalog,
  appBaseUrl: string,
  childrenByInvoice: Map<string, FinancialLedgerChild[]>,
  related: Map<string, { paymentCents: string; adjustmentCents: string }>,
): FinancialLedgerRow[] {
  const meta = new Map(catalog.locations.map((l) => [l.id, l]))
  return raw.map((row) => {
    const locationId = asLocationId(row.locationId)
    const loc = meta.get(locationId)
    const invoiceId = String(row.invoiceId)
    const relatedMoney = related.get(invoiceId)
    const at = asDate(row.metricAt)
    const issuedAt = asDate(row.issuedAt)
    return {
      slug: String(row.invoiceSlug ?? ''),
      invoiceSlug: row.invoiceSlug,
      ehrId: row.invoiceEhrId ?? null,
      patientSlug: row.patientSlug,
      patientDisplayName: patientDisplayName(row),
      locationSlug: loc?.slug ?? null,
      locationName: loc?.name ?? 'Unattributed',
      unattributed: loc?.unattributed ?? locationId === UNATTRIBUTED_LOCATION_ID,
      amountCents: centsString(parseCents(row.cents)),
      relatedPaymentCents: relatedMoney?.paymentCents ?? '0',
      relatedAdjustmentCents: relatedMoney?.adjustmentCents ?? '0',
      issuedAt: issuedAt?.toISOString() ?? null,
      metricAt: at?.toISOString() ?? null,
      sunoUrl: sunoPatientUrl(appBaseUrl, row.patientEhrId),
      children: childrenByInvoice.get(invoiceId) ?? [],
    }
  })
}

async function loadLineChildren(
  dataSource: DataSource,
  catalog: FinancialCatalog,
  invoiceIds: string[],
  kind: FinancialLedgerKind,
  asOf?: Date,
): Promise<Map<string, FinancialLedgerChild[]>> {
  const out = new Map<string, FinancialLedgerChild[]>()
  if (invoiceIds.length === 0) return out
  const locSql = attributedLocationSql('invoice.locationId')
  switch (kind) {
    case 'billing-queue': {
      const rows = await dataSource
        .getRepository(CdrLineItem)
        .createQueryBuilder('line')
        .innerJoin(CdrInvoice, 'invoice', 'invoice.id = line.invoiceId')
        .select('invoice.id', 'invoiceId')
        .addSelect('line.slug', 'slug')
        .addSelect('line.description', 'description')
        .addSelect('CAST(line.totalAmountCents AS SIGNED)', 'cents')
        .addSelect('invoice.issuedAt', 'metricAt')
        .where('invoice.id IN (:...invoiceIds)', { invoiceIds })
        .andWhere('line.deactivatedAt IS NULL')
        .andWhere('invoice.deactivatedAt IS NULL')
        .andWhere('invoice.status IN (:...queueStatuses)', { queueStatuses: BILLING_QUEUE_STATUSES })
        .getRawMany<{
          invoiceId: string
          slug: string
          description: string | null
          cents: string | number | null
          metricAt: Date | string | null
        }>()
      for (const row of rows) {
        const at = asDate(row.metricAt)
        const list = out.get(String(row.invoiceId)) ?? []
        list.push({
          slug: row.slug,
          kind: 'line',
          description: row.description,
          amountCents: centsString(parseCents(row.cents)),
          metricAt: at?.toISOString() ?? null,
        })
        out.set(String(row.invoiceId), list)
      }
      return out
    }
    case 'invoiced':
    case 'upcoming-invoiced': {
      const window = locationInstantWindowOr(
        locSql,
        'invoice.issuedAt',
        catalog,
        kind === 'upcoming-invoiced' ? 'ledUpCh' : 'ledInvCh',
        kind === 'upcoming-invoiced' ? 'civilUpcoming' : 'civilThroughAsOf',
      )
      const rows = await dataSource
        .getRepository(CdrLineItem)
        .createQueryBuilder('line')
        .innerJoin(CdrInvoice, 'invoice', 'invoice.id = line.invoiceId')
        .select('invoice.id', 'invoiceId')
        .addSelect('line.slug', 'slug')
        .addSelect('line.description', 'description')
        .addSelect('CAST(line.totalAmountCents AS SIGNED)', 'cents')
        .addSelect('invoice.issuedAt', 'metricAt')
        .where('invoice.id IN (:...invoiceIds)', { invoiceIds })
        .andWhere('line.deactivatedAt IS NULL')
        .andWhere(invoiceActiveSql(), { excludedStatuses: EXCLUDED_STATUSES })
        .andWhere(window.sql, window.params)
        .getRawMany<{
          invoiceId: string
          slug: string
          description: string | null
          cents: string | number | null
          metricAt: Date | string | null
        }>()
      for (const row of rows) {
        const at = asDate(row.metricAt)
        const list = out.get(String(row.invoiceId)) ?? []
        list.push({
          slug: row.slug,
          kind: 'line',
          description: row.description,
          amountCents: centsString(parseCents(row.cents)),
          metricAt: at?.toISOString() ?? null,
        })
        out.set(String(row.invoiceId), list)
      }
      return out
    }
    case 'delivered': {
      const instantSql = financialDeliveredInstantSql()
      const deviceWindow = locationInstantWindowOr(
        locSql,
        'line.deliveredAt',
        catalog,
        'ledDelChDev',
        'civilThroughAsOf',
      )
      const serviceWindow = locationServiceDeliveredWindowOr(
        locSql,
        catalog,
        asOf ?? new Date(),
        'ledDelChSvc',
      )
      const unverifiedWindow = locationInstantWindowOr(
        locSql,
        'invoice.issuedAt',
        catalog,
        'ledDelChUnv',
        'civilThroughAsOf',
      )
      const whereSql = financialDeliveredCandidateSql({
        deviceWindow,
        serviceWindow,
        unverifiedWindow,
      })
      const rows = await dataSource
        .getRepository(CdrLineItem)
        .createQueryBuilder('line')
        .innerJoin(CdrInvoice, 'invoice', 'invoice.id = line.invoiceId')
        .leftJoin(CdrVisit, 'visit', 'visit.id = invoice.visitId AND visit.deactivatedAt IS NULL')
        .select('invoice.id', 'invoiceId')
        .addSelect('line.slug', 'slug')
        .addSelect('line.description', 'description')
        .addSelect('CAST(line.totalAmountCents AS SIGNED)', 'cents')
        .addSelect(instantSql, 'metricAt')
        .where('invoice.id IN (:...invoiceIds)', { invoiceIds })
        .andWhere('line.deactivatedAt IS NULL')
        .andWhere(invoiceActiveSql())
        .andWhere(whereSql)
        .setParameters({
          invoiceIds,
          excludedStatuses: EXCLUDED_STATUSES,
          deviceCodes: FINANCIAL_DELIVERED_DEVICE_CODES,
          ...deviceWindow.params,
          ...serviceWindow.params,
          ...unverifiedWindow.params,
        })
        .getRawMany<{
          invoiceId: string
          slug: string
          description: string | null
          cents: string | number | null
          metricAt: Date | string | null
        }>()
      for (const row of rows) {
        const at = asDate(row.metricAt)
        const list = out.get(String(row.invoiceId)) ?? []
        list.push({
          slug: row.slug,
          kind: 'line',
          description: row.description,
          amountCents: centsString(parseCents(row.cents)),
          metricAt: at?.toISOString() ?? null,
        })
        out.set(String(row.invoiceId), list)
      }
      return out
    }
    case 'collected':
    case 'draft-payments':
    case 'refunds':
      return out
    default: {
      const _exhaustive: never = kind
      return _exhaustive
    }
  }
}

async function loadPaymentChildren(
  dataSource: DataSource,
  catalog: FinancialCatalog,
  invoiceIds: string[],
  paymentIds: string[],
  spec: ReturnType<typeof paymentLedgerSpec>,
): Promise<Map<string, FinancialLedgerChild[]>> {
  const out = new Map<string, FinancialLedgerChild[]>()
  if (invoiceIds.length === 0 && paymentIds.length === 0) return out
  const locSql = 'COALESCE(payment.location_id, invoice.location_id, 0)'
  const window = locationInstantWindowOr(
    locSql,
    'payment.paidAt',
    catalog,
    spec.childPrefix,
    'civilThroughAsOf',
  )
  const qb = dataSource
    .getRepository(CdrPayment)
    .createQueryBuilder('payment')
    .leftJoin(CdrInvoice, 'invoice', 'invoice.id = payment.invoiceId')
    .select('payment.invoiceId', 'invoiceId')
    .addSelect('payment.id', 'paymentId')
    .addSelect('payment.slug', 'slug')
    .addSelect('payment.description', 'description')
    .addSelect(spec.sumSql, 'cents')
    .addSelect('payment.paidAt', 'metricAt')
    .where('payment.deactivatedAt IS NULL')
    .andWhere('payment.paidAt IS NOT NULL')
    .andWhere(window.sql, window.params)
    .andWhere(spec.invoiceSql, spec.invoiceParams)
  if (spec.typeSql != null) qb.andWhere(spec.typeSql)
  if (invoiceIds.length > 0 && paymentIds.length > 0) {
    qb.andWhere('(payment.invoiceId IN (:...invoiceIds) OR payment.id IN (:...paymentIds))', {
      invoiceIds,
      paymentIds,
    })
  } else if (invoiceIds.length > 0) {
    qb.andWhere('payment.invoiceId IN (:...invoiceIds)', { invoiceIds })
  } else {
    qb.andWhere('payment.id IN (:...paymentIds)', { paymentIds })
  }
  const rows = await qb.getRawMany<{
    invoiceId: string | number | null
    paymentId: string
    slug: string
    description: string | null
    cents: string | number | null
    metricAt: Date | string | null
  }>()
  for (const row of rows) {
    const at = asDate(row.metricAt)
    const key = row.invoiceId != null ? `i:${String(row.invoiceId)}` : `p:${String(row.paymentId)}`
    const list = out.get(key) ?? []
    list.push({
      slug: row.slug,
      kind: 'payment',
      description: row.description,
      amountCents: centsString(parseCents(row.cents)),
      metricAt: at?.toISOString() ?? null,
    })
    out.set(key, list)
  }
  return out
}

async function loadRelatedThisMonth(
  dataSource: DataSource,
  catalog: FinancialCatalog,
  invoiceIds: string[],
  opts: { invoiceMode?: 'live' | 'draft'; paymentSum?: 'signed' | 'inbound' } = {},
): Promise<Map<string, { paymentCents: string; adjustmentCents: string }>> {
  const invoiceMode = opts.invoiceMode ?? 'live'
  const paymentSumSql =
    opts.paymentSum === 'inbound'
      ? billingInboundCentsSql('payment')
      : billingTransactionSignedCentsSql('payment')
  const out = new Map<string, { paymentCents: string; adjustmentCents: string }>()
  if (invoiceIds.length === 0) return out
  const payLoc = 'COALESCE(payment.location_id, invoice.location_id, 0)'
  const adjLoc = 'COALESCE(adj.location_id, invoice.location_id, 0)'
  const payWindow = locationInstantWindowOr(
    payLoc,
    'payment.paidAt',
    catalog,
    'ledRelPay',
    'civilThroughAsOf',
  )
  const adjWindow = locationInstantWindowOr(
    adjLoc,
    'adj.adjustedAt',
    catalog,
    'ledRelAdj',
    'civilThroughAsOf',
  )
  const relatedInvoiceSql =
    invoiceMode === 'draft'
      ? '(invoice.deactivatedAt IS NULL AND invoice.status = :draftStatus)'
      : '(invoice.deactivatedAt IS NULL AND (invoice.status IS NULL OR invoice.status NOT IN (:...excludedStatuses)))'
  const relatedInvoiceParams =
    invoiceMode === 'draft'
      ? { draftStatus: 'draft' }
      : { excludedStatuses: EXCLUDED_STATUSES }

  const [payments, adjustments] = await Promise.all([
    dataSource
      .getRepository(CdrPayment)
      .createQueryBuilder('payment')
      .leftJoin(CdrInvoice, 'invoice', 'invoice.id = payment.invoiceId')
      .select('payment.invoiceId', 'invoiceId')
      .addSelect(`COALESCE(SUM(${paymentSumSql}), 0)`, 'cents')
      .where('payment.invoiceId IN (:...invoiceIds)', { invoiceIds })
      .andWhere('payment.deactivatedAt IS NULL')
      .andWhere('payment.paidAt IS NOT NULL')
      .andWhere(payWindow.sql, payWindow.params)
      .andWhere(relatedInvoiceSql, relatedInvoiceParams)
      .groupBy('payment.invoiceId')
      .getRawMany<{ invoiceId: string; cents: string | number | null }>(),
    dataSource
      .getRepository(CdrAdjustment)
      .createQueryBuilder('adj')
      .leftJoin(CdrInvoice, 'invoice', 'invoice.id = adj.invoiceId')
      .select('adj.invoiceId', 'invoiceId')
      .addSelect('COALESCE(SUM(CAST(adj.amountCents AS SIGNED)), 0)', 'cents')
      .where('adj.invoiceId IN (:...invoiceIds)', { invoiceIds })
      .andWhere('adj.deactivatedAt IS NULL')
      .andWhere('adj.adjustedAt IS NOT NULL')
      .andWhere(adjWindow.sql, adjWindow.params)
      .andWhere(relatedInvoiceSql, relatedInvoiceParams)
      .groupBy('adj.invoiceId')
      .getRawMany<{ invoiceId: string; cents: string | number | null }>(),
  ])

  for (const id of invoiceIds) {
    out.set(id, { paymentCents: '0', adjustmentCents: '0' })
  }
  for (const row of payments) {
    const existing = out.get(String(row.invoiceId)) ?? { paymentCents: '0', adjustmentCents: '0' }
    existing.paymentCents = centsString(parseCents(row.cents))
    out.set(String(row.invoiceId), existing)
  }
  for (const row of adjustments) {
    const existing = out.get(String(row.invoiceId)) ?? { paymentCents: '0', adjustmentCents: '0' }
    existing.adjustmentCents = centsString(parseCents(row.cents))
    out.set(String(row.invoiceId), existing)
  }
  return out
}
