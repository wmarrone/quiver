import type { DataSource, ObjectLiteral, SelectQueryBuilder } from 'typeorm'
import {
  FINANCIAL_DEVICE_TYPE_CODES,
  FINANCIAL_SERIAL_TYPE_CODES,
  FINANCIAL_STUCK_VISIT_STATUSES,
  type FinancialDashboardView,
  type FinancialWorklistKind,
  type FinancialWorklistResponse,
  type FinancialWorklistRow,
  type ListSortOrder,
} from '@quiver/types'
import { CdrAppointmentType } from '../../entities/CdrAppointmentType'
import { CdrInvoice } from '../../entities/CdrInvoice'
import { CdrLineItem } from '../../entities/CdrLineItem'
import { CdrPatient } from '../../entities/CdrPatient'
import { CdrPatientDevice } from '../../entities/CdrPatientDevice'
import { CdrVisit } from '../../entities/CdrVisit'
import { attributedLocationSql, UNATTRIBUTED_LOCATION_ID } from '../vcp/vcpAttributedLocation'
import { EXCLUDED_INVOICE_STATUSES } from '../vcp/vcpPlannerInvoiceWindow'
import type { FinancialCatalog } from './financialCatalog'
import { centsString, parseCents } from './financialCents'
import { locationBeforeInstantOr, locationInstantWindowOr } from './financialLocationPredicates'
import { sunoAppointmentUrl, sunoPatientUrl } from './financialSunoLinks'
import { asDate, asLocationId } from './financialParse'
import { endOfLocalDayExclusive } from './locationMonthWindow'
import { offsetSkip } from '../../util/offsetListQuery'

const EXCLUDED_STATUSES = [...EXCLUDED_INVOICE_STATUSES]
const DEVICE_CODES = [...FINANCIAL_DEVICE_TYPE_CODES]
const SERIAL_CODES = [...FINANCIAL_SERIAL_TYPE_CODES]
const STUCK_STATUSES = [...FINANCIAL_STUCK_VISIT_STATUSES]

export type FinancialWorklistPage = {
  kind: FinancialWorklistKind
  page: number
  pageSize: number
  order: ListSortOrder
}

type NameRow = {
  displayFullName: string | null
  givenName: string | null
  familyName: string | null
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

function resolveAppointmentTypeName(
  catalogName: string | null | undefined,
  ehrAppointmentTypeId: string | null | undefined,
): string | null {
  const name = catalogName?.trim()
  if (name != null && name.length > 0) return name
  const ehrId = ehrAppointmentTypeId?.trim()
  return ehrId != null && ehrId.length > 0 ? ehrId : null
}

export function emptyWorklistResponse(
  view: FinancialDashboardView,
  page: FinancialWorklistPage,
): FinancialWorklistResponse {
  return {
    view,
    kind: page.kind,
    items: [],
    page: page.page,
    pageSize: page.pageSize,
    total: 0,
  }
}

function worklistResponse(
  view: FinancialDashboardView,
  page: FinancialWorklistPage,
  items: FinancialWorklistRow[],
  total: number,
): FinancialWorklistResponse {
  return {
    view,
    kind: page.kind,
    items,
    page: page.page,
    pageSize: page.pageSize,
    total,
  }
}

function parseCount(value: string | number | null | undefined): number {
  const n = Number.parseInt(String(value ?? 0), 10)
  return Number.isFinite(n) ? n : 0
}

/** COUNT(*) clone + LIMIT/OFFSET on the same QueryBuilder (R0 PHI lists). */
async function countAndPage<T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  page: FinancialWorklistPage,
): Promise<{ raw: Array<Record<string, unknown>>; total: number }> {
  const total = await qb.clone().getCount()
  const raw = await qb
    .skip(offsetSkip(page.page, page.pageSize))
    .take(page.pageSize)
    .getRawMany<Record<string, unknown>>()
  return { raw, total }
}

export async function listUndeliveredDevicesWorklist(
  dataSource: DataSource,
  catalog: FinancialCatalog,
  appBaseUrl: string,
  page: FinancialWorklistPage,
  view: FinancialDashboardView,
): Promise<FinancialWorklistResponse> {
  const locSql = attributedLocationSql('invoice.locationId')
  const issuedWindow = locationInstantWindowOr(
    locSql,
    'invoice.issuedAt',
    catalog,
    'undeliv',
    'civilThroughAsOf',
  )
  const qb = dataSource
    .getRepository(CdrLineItem)
    .createQueryBuilder('line')
    .innerJoin(CdrInvoice, 'invoice', 'invoice.id = line.invoiceId')
    .innerJoin(CdrPatient, 'patient', 'patient.id = invoice.patientId')
    .select('line.slug', 'slug')
    .addSelect('patient.slug', 'patientSlug')
    .addSelect('patient.displayFullName', 'displayFullName')
    .addSelect('patient.givenName', 'givenName')
    .addSelect('patient.familyName', 'familyName')
    .addSelect('patient.ehrId', 'patientEhrId')
    .addSelect('invoice.slug', 'invoiceSlug')
    .addSelect(locSql, 'locationId')
    .addSelect('CAST(line.totalAmountCents AS SIGNED)', 'cents')
    .where('invoice.orgId IN (:...orgIds)', { orgIds: catalog.orgIds })
    .andWhere('line.deactivatedAt IS NULL')
    .andWhere('invoice.deactivatedAt IS NULL')
    .andWhere('(invoice.status IS NULL OR invoice.status NOT IN (:...excludedStatuses))', {
      excludedStatuses: EXCLUDED_STATUSES,
    })
    .andWhere('line.typeCode IN (:...deviceCodes)', { deviceCodes: DEVICE_CODES })
    .andWhere('line.deliveredAt IS NULL')
    .andWhere('invoice.issuedAt IS NOT NULL')
    .andWhere(issuedWindow.sql, issuedWindow.params)
    .andWhere(`${locSql} IN (:...locationIds)`, { locationIds: catalog.locationIds })
    .orderBy('CAST(line.totalAmountCents AS SIGNED)', page.order)
    .addOrderBy('line.id', page.order)

  const { raw, total } = await countAndPage(qb, page)
  const meta = new Map(catalog.locations.map((l) => [l.id, l]))
  const items = raw.map((row) => {
    const locationId = asLocationId(row.locationId as string | number | null)
    const loc = meta.get(locationId)
    return {
      slug: String(row.slug),
      patientSlug: String(row.patientSlug),
      patientDisplayName: patientDisplayName(row as NameRow),
      locationSlug: loc?.slug ?? null,
      locationName: loc?.name ?? 'Unattributed',
      unattributed: loc?.unattributed ?? locationId === UNATTRIBUTED_LOCATION_ID,
      amountCents: centsString(parseCents(row.cents as string | number | null)),
      sunoUrl: sunoPatientUrl(appBaseUrl, (row.patientEhrId as string | null) ?? null),
      invoiceSlug: String(row.invoiceSlug),
      visitSlug: null,
      visitStatus: null,
      scheduledAt: null,
      appointmentTypeName: null,
      serialNumber: null,
      deviceSerialNumber: null,
    }
  })
  return worklistResponse(view, page, items, total)
}

export async function listStuckAppointmentsWorklist(
  dataSource: DataSource,
  catalog: FinancialCatalog,
  appBaseUrl: string,
  asOf: Date,
  page: FinancialWorklistPage,
  view: FinancialDashboardView,
): Promise<FinancialWorklistResponse> {
  const locSql = attributedLocationSql('visit.locationId')
  const eodByTz = new Map<string, Date>()
  const bounds = catalog.locations.map((loc) => {
    let eod = eodByTz.get(loc.timeZone)
    if (eod == null) {
      eod = endOfLocalDayExclusive(asOf, loc.timeZone)
      eodByTz.set(loc.timeZone, eod)
    }
    return { locationId: loc.id, before: eod }
  })
  const before = locationBeforeInstantOr(locSql, 'visit.scheduledAt', bounds, 'stuck')

  const countQb = dataSource
    .getRepository(CdrVisit)
    .createQueryBuilder('visit')
    .innerJoin(CdrPatient, 'patient', 'patient.id = visit.patientId')
    .where('visit.orgId IN (:...orgIds)', { orgIds: catalog.orgIds })
    .andWhere('visit.deactivatedAt IS NULL')
    .andWhere('visit.status IN (:...stuck)', { stuck: STUCK_STATUSES })
    .andWhere('visit.scheduledAt IS NOT NULL')
    .andWhere(before.sql, before.params)
    .andWhere(`${locSql} IN (:...locationIds)`, { locationIds: catalog.locationIds })
  const total = parseCount(
    (await countQb.select('COUNT(DISTINCT visit.id)', 'cnt').getRawOne<{ cnt: string | number | null }>())
      ?.cnt,
  )

  const raw = await dataSource
    .getRepository(CdrVisit)
    .createQueryBuilder('visit')
    .innerJoin(CdrPatient, 'patient', 'patient.id = visit.patientId')
    .leftJoin(
      CdrInvoice,
      'invoice',
      'invoice.visitId = visit.id AND invoice.deactivatedAt IS NULL AND (invoice.status IS NULL OR invoice.status NOT IN (:...excludedStatuses))',
      { excludedStatuses: EXCLUDED_STATUSES },
    )
    .leftJoin(CdrLineItem, 'line', 'line.invoiceId = invoice.id AND line.deactivatedAt IS NULL')
    .leftJoin(
      CdrAppointmentType,
      'apptType',
      'apptType.id = visit.appointmentTypeId AND apptType.deactivatedAt IS NULL',
    )
    .select('visit.slug', 'slug')
    .addSelect('patient.slug', 'patientSlug')
    .addSelect('patient.displayFullName', 'displayFullName')
    .addSelect('patient.givenName', 'givenName')
    .addSelect('patient.familyName', 'familyName')
    .addSelect('patient.ehrId', 'patientEhrId')
    .addSelect('visit.ehrId', 'visitEhrId')
    .addSelect('visit.status', 'visitStatus')
    .addSelect('visit.scheduledAt', 'scheduledAt')
    .addSelect('MAX(apptType.name)', 'appointmentTypeName')
    .addSelect('MAX(visit.ehrAppointmentTypeId)', 'ehrAppointmentTypeId')
    .addSelect(locSql, 'locationId')
    .addSelect('COALESCE(SUM(CAST(line.totalAmountCents AS SIGNED)), 0)', 'cents')
    .addSelect('MAX(invoice.slug)', 'invoiceSlug')
    .where('visit.orgId IN (:...orgIds)', { orgIds: catalog.orgIds })
    .andWhere('visit.deactivatedAt IS NULL')
    .andWhere('visit.status IN (:...stuck)', { stuck: STUCK_STATUSES })
    .andWhere('visit.scheduledAt IS NOT NULL')
    .andWhere(before.sql, before.params)
    .andWhere(`${locSql} IN (:...locationIds)`, { locationIds: catalog.locationIds })
    .groupBy('visit.id')
    .addGroupBy('patient.id')
    .orderBy('COALESCE(SUM(CAST(line.totalAmountCents AS SIGNED)), 0)', page.order)
    .addOrderBy('visit.scheduledAt', 'ASC')
    .skip(offsetSkip(page.page, page.pageSize))
    .take(page.pageSize)
    .getRawMany<{
      slug: string
      patientSlug: string
      displayFullName: string | null
      givenName: string | null
      familyName: string | null
      patientEhrId: string | null
      visitEhrId: string | null
      visitStatus: string | null
      scheduledAt: Date | string | null
      appointmentTypeName: string | null
      ehrAppointmentTypeId: string | null
      locationId: string | number | null
      cents: string | number | null
      invoiceSlug: string | null
    }>()

  const meta = new Map(catalog.locations.map((l) => [l.id, l]))
  const items = raw.map((row) => {
    const locationId = asLocationId(row.locationId)
    const loc = meta.get(locationId)
    const at = asDate(row.scheduledAt)
    return {
      slug: row.slug,
      patientSlug: row.patientSlug,
      patientDisplayName: patientDisplayName(row),
      locationSlug: loc?.slug ?? null,
      locationName: loc?.name ?? 'Unattributed',
      unattributed: loc?.unattributed ?? locationId === UNATTRIBUTED_LOCATION_ID,
      amountCents: centsString(parseCents(row.cents)),
      sunoUrl: sunoAppointmentUrl(appBaseUrl, row.patientEhrId, row.visitEhrId),
      invoiceSlug: row.invoiceSlug,
      visitSlug: row.slug,
      visitStatus: row.visitStatus,
      scheduledAt: at?.toISOString() ?? null,
      appointmentTypeName: resolveAppointmentTypeName(
        row.appointmentTypeName,
        row.ehrAppointmentTypeId,
      ),
      serialNumber: null,
      deviceSerialNumber: null,
    }
  })
  return worklistResponse(view, page, items, total)
}

export async function listMissingSerialWorklist(
  dataSource: DataSource,
  catalog: FinancialCatalog,
  appBaseUrl: string,
  page: FinancialWorklistPage,
  view: FinancialDashboardView,
): Promise<FinancialWorklistResponse> {
  const locSql = attributedLocationSql('invoice.locationId')
  const deliveredWindow = locationInstantWindowOr(
    locSql,
    'line.deliveredAt',
    catalog,
    'serial',
    'civilThroughAsOf',
  )
  const qb = dataSource
    .getRepository(CdrLineItem)
    .createQueryBuilder('line')
    .innerJoin(CdrInvoice, 'invoice', 'invoice.id = line.invoiceId')
    .innerJoin(CdrPatient, 'patient', 'patient.id = invoice.patientId')
    .leftJoin(
      CdrPatientDevice,
      'device',
      'device.lineItemId = line.id AND device.deactivatedAt IS NULL',
    )
    .select('line.slug', 'slug')
    .addSelect('patient.slug', 'patientSlug')
    .addSelect('patient.displayFullName', 'displayFullName')
    .addSelect('patient.givenName', 'givenName')
    .addSelect('patient.familyName', 'familyName')
    .addSelect('patient.ehrId', 'patientEhrId')
    .addSelect('invoice.slug', 'invoiceSlug')
    .addSelect(locSql, 'locationId')
    .addSelect('CAST(line.totalAmountCents AS SIGNED)', 'cents')
    .addSelect('line.serialNumber', 'serialNumber')
    .addSelect('device.serialNumber', 'deviceSerialNumber')
    .where('invoice.orgId IN (:...orgIds)', { orgIds: catalog.orgIds })
    .andWhere('line.deactivatedAt IS NULL')
    .andWhere('invoice.deactivatedAt IS NULL')
    .andWhere('(invoice.status IS NULL OR invoice.status NOT IN (:...excludedStatuses))', {
      excludedStatuses: EXCLUDED_STATUSES,
    })
    .andWhere('line.typeCode IN (:...serialCodes)', { serialCodes: SERIAL_CODES })
    .andWhere('line.deliveredAt IS NOT NULL')
    .andWhere(deliveredWindow.sql, deliveredWindow.params)
    .andWhere('(line.serialNumber IS NULL OR TRIM(line.serialNumber) = :empty)', { empty: '' })
    .andWhere(`${locSql} IN (:...locationIds)`, { locationIds: catalog.locationIds })
    .orderBy('CAST(line.totalAmountCents AS SIGNED)', page.order)
    .addOrderBy('line.id', page.order)

  const total = parseCount(
    (
      await dataSource
        .getRepository(CdrLineItem)
        .createQueryBuilder('line')
        .innerJoin(CdrInvoice, 'invoice', 'invoice.id = line.invoiceId')
        .where('invoice.orgId IN (:...orgIds)', { orgIds: catalog.orgIds })
        .andWhere('line.deactivatedAt IS NULL')
        .andWhere('invoice.deactivatedAt IS NULL')
        .andWhere('(invoice.status IS NULL OR invoice.status NOT IN (:...excludedStatuses))', {
          excludedStatuses: EXCLUDED_STATUSES,
        })
        .andWhere('line.typeCode IN (:...serialCodes)', { serialCodes: SERIAL_CODES })
        .andWhere('line.deliveredAt IS NOT NULL')
        .andWhere(deliveredWindow.sql, deliveredWindow.params)
        .andWhere('(line.serialNumber IS NULL OR TRIM(line.serialNumber) = :empty)', { empty: '' })
        .andWhere(`${locSql} IN (:...locationIds)`, { locationIds: catalog.locationIds })
        .select('COUNT(DISTINCT line.id)', 'cnt')
        .getRawOne<{ cnt: string | number | null }>()
    )?.cnt,
  )
  const raw = await qb
    .skip(offsetSkip(page.page, page.pageSize))
    .take(page.pageSize)
    .getRawMany<Record<string, unknown>>()
  const meta = new Map(catalog.locations.map((l) => [l.id, l]))
  const items = raw.map((row) => {
    const locationId = asLocationId(row.locationId as string | number | null)
    const loc = meta.get(locationId)
    return {
      slug: String(row.slug),
      patientSlug: String(row.patientSlug),
      patientDisplayName: patientDisplayName(row as NameRow),
      locationSlug: loc?.slug ?? null,
      locationName: loc?.name ?? 'Unattributed',
      unattributed: loc?.unattributed ?? locationId === UNATTRIBUTED_LOCATION_ID,
      amountCents: centsString(parseCents(row.cents as string | number | null)),
      sunoUrl: sunoPatientUrl(appBaseUrl, (row.patientEhrId as string | null) ?? null),
      invoiceSlug: String(row.invoiceSlug),
      visitSlug: null,
      visitStatus: null,
      scheduledAt: null,
      appointmentTypeName: null,
      serialNumber: (row.serialNumber as string | null) ?? null,
      deviceSerialNumber: (row.deviceSerialNumber as string | null) ?? null,
    }
  })
  return worklistResponse(view, page, items, total)
}

export async function listFinancialWorklist(
  dataSource: DataSource,
  catalog: FinancialCatalog,
  appBaseUrl: string,
  page: FinancialWorklistPage,
  asOf: Date,
  view: FinancialDashboardView,
): Promise<FinancialWorklistResponse> {
  if (page.kind === 'undelivered-devices') {
    return listUndeliveredDevicesWorklist(dataSource, catalog, appBaseUrl, page, view)
  }
  if (page.kind === 'stuck-appointments') {
    return listStuckAppointmentsWorklist(dataSource, catalog, appBaseUrl, asOf, page, view)
  }
  return listMissingSerialWorklist(dataSource, catalog, appBaseUrl, page, view)
}
