import type { DataSource } from 'typeorm'
import {
  type FinancialDashboardView,
  type FinancialOpportunityVisitResponse,
  type FinancialOpportunityVisitRow,
  type ListSortOrder,
} from '@quiver/types'
import { CdrAppointmentType } from '../../entities/CdrAppointmentType'
import { CdrInvoice } from '../../entities/CdrInvoice'
import { CdrLineItem } from '../../entities/CdrLineItem'
import { CdrPatient } from '../../entities/CdrPatient'
import { CdrVisit } from '../../entities/CdrVisit'
import { offsetSkip } from '../../util/offsetListQuery'
import { attributedLocationSql, UNATTRIBUTED_LOCATION_ID } from '../vcp/vcpAttributedLocation'
import { EXCLUDED_INVOICE_STATUSES } from '../vcp/vcpPlannerInvoiceWindow'
import type { FinancialCatalog } from './financialCatalog'
import { centsString, parseCents } from './financialCents'
import { applyFinancialForecastOpportunityWhere } from './financialForecastOpportunity'
import { locationInstantWindowOr } from './financialLocationPredicates'
import { asDate, asLocationId } from './financialParse'
import { sunoAppointmentUrl } from './financialSunoLinks'

const EXCLUDED_STATUSES = [...EXCLUDED_INVOICE_STATUSES]

export type FinancialOpportunityVisitPage = {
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

function parseCount(value: string | number | null | undefined): number {
  const n = Number.parseInt(String(value ?? 0), 10)
  return Number.isFinite(n) ? n : 0
}

export function emptyOpportunityVisitResponse(
  view: FinancialDashboardView,
  page: FinancialOpportunityVisitPage,
): FinancialOpportunityVisitResponse {
  return {
    view,
    items: [],
    page: page.page,
    pageSize: page.pageSize,
    total: 0,
  }
}

export type OpportunityVisitLocationFold = {
  locationId: number
  visitCount: number
  invoicedCents: number
}

/** Group remaining-opportunity visits by location, not by day. */
export function foldOpportunityVisitsByLocation(
  rows: ReadonlyArray<{ locationId: number; visitCount: number; invoicedCents: number }>,
): OpportunityVisitLocationFold[] {
  const byLoc = new Map<number, { visitCount: number; invoicedCents: number }>()
  for (const row of rows) {
    const cur = byLoc.get(row.locationId) ?? { visitCount: 0, invoicedCents: 0 }
    cur.visitCount += row.visitCount
    cur.invoicedCents += row.invoicedCents
    byLoc.set(row.locationId, cur)
  }
  return [...byLoc.entries()].map(([locationId, v]) => ({
    locationId,
    visitCount: v.visitCount,
    invoicedCents: v.invoicedCents,
  }))
}

export async function listOpportunityVisits(
  dataSource: DataSource,
  catalog: FinancialCatalog,
  appBaseUrl: string,
  page: FinancialOpportunityVisitPage,
  asOf: Date,
  view: FinancialDashboardView,
): Promise<FinancialOpportunityVisitResponse> {
  const locSql = attributedLocationSql('visit.locationId')
  const window = locationInstantWindowOr(locSql, 'visit.scheduledAt', catalog, 'oppList')

  const countQb = dataSource
    .getRepository(CdrVisit)
    .createQueryBuilder('visit')
    .leftJoin(
      CdrAppointmentType,
      'apt',
      'apt.id = visit.appointmentTypeId AND apt.orgId = visit.orgId AND apt.deactivatedAt IS NULL',
    )
    .innerJoin(CdrPatient, 'patient', 'patient.id = visit.patientId')
    .where('visit.orgId IN (:...orgIds)', { orgIds: catalog.orgIds })
    .andWhere('visit.deactivatedAt IS NULL')
    .andWhere('visit.scheduledAt IS NOT NULL')
    .andWhere('visit.scheduledAt >= :asOf', { asOf })
    .andWhere(window.sql, window.params)
    .andWhere(`${locSql} IN (:...locationIds)`, { locationIds: catalog.locationIds })
  applyFinancialForecastOpportunityWhere(countQb)
  const total = parseCount(
    (await countQb.select('COUNT(DISTINCT visit.id)', 'cnt').getRawOne<{ cnt: string | number | null }>())
      ?.cnt,
  )

  const qb = dataSource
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
      'apt',
      'apt.id = visit.appointmentTypeId AND apt.orgId = visit.orgId AND apt.deactivatedAt IS NULL',
    )
    .select('visit.slug', 'slug')
    .addSelect('visit.ehrId', 'ehrId')
    .addSelect('patient.slug', 'patientSlug')
    .addSelect('patient.displayFullName', 'displayFullName')
    .addSelect('patient.givenName', 'givenName')
    .addSelect('patient.familyName', 'familyName')
    .addSelect('patient.ehrId', 'patientEhrId')
    .addSelect('visit.status', 'visitStatus')
    .addSelect('visit.scheduledAt', 'scheduledAt')
    .addSelect('MAX(apt.name)', 'appointmentTypeName')
    .addSelect('MAX(visit.ehr_appointment_type_id)', 'ehrAppointmentTypeId')
    .addSelect(locSql, 'locationId')
    .addSelect('COALESCE(SUM(CAST(line.totalAmountCents AS SIGNED)), 0)', 'cents')
    .where('visit.orgId IN (:...orgIds)', { orgIds: catalog.orgIds })
    .andWhere('visit.deactivatedAt IS NULL')
    .andWhere('visit.scheduledAt IS NOT NULL')
    .andWhere('visit.scheduledAt >= :asOf', { asOf })
    .andWhere(window.sql, window.params)
    .andWhere(`${locSql} IN (:...locationIds)`, { locationIds: catalog.locationIds })
  applyFinancialForecastOpportunityWhere(qb)
  const raw = await qb
    .groupBy('visit.id')
    .addGroupBy('patient.id')
    .orderBy('visit.scheduledAt', page.order)
    .addOrderBy('visit.id', page.order)
    .skip(offsetSkip(page.page, page.pageSize))
    .take(page.pageSize)
    .getRawMany<{
      slug: string
      ehrId: string | null
      patientSlug: string
      displayFullName: string | null
      givenName: string | null
      familyName: string | null
      patientEhrId: string | null
      visitStatus: string | null
      scheduledAt: Date | string | null
      appointmentTypeName: string | null
      ehrAppointmentTypeId: string | null
      locationId: string | number | null
      cents: string | number | null
    }>()

  const meta = new Map(catalog.locations.map((l) => [l.id, l]))
  const items: FinancialOpportunityVisitRow[] = raw.map((row) => {
    const locationId = asLocationId(row.locationId)
    const loc = meta.get(locationId)
    const at = asDate(row.scheduledAt)
    return {
      slug: row.slug,
      ehrId: row.ehrId,
      patientSlug: row.patientSlug,
      patientDisplayName: patientDisplayName(row),
      locationSlug: loc?.slug ?? null,
      locationName: loc?.name ?? 'Unattributed',
      unattributed: loc?.unattributed ?? locationId === UNATTRIBUTED_LOCATION_ID,
      scheduledAt: at?.toISOString() ?? null,
      visitStatus: row.visitStatus,
      appointmentTypeName: resolveAppointmentTypeName(
        row.appointmentTypeName,
        row.ehrAppointmentTypeId,
      ),
      amountCents: centsString(parseCents(row.cents)),
      sunoUrl: sunoAppointmentUrl(appBaseUrl, row.patientEhrId, row.ehrId),
    }
  })
  return {
    view,
    items,
    page: page.page,
    pageSize: page.pageSize,
    total,
  }
}
