import type { DataSource } from 'typeorm'
import {
  NEW_PATIENT_WINDOW_DAYS,
  activeLineSql,
  countableInvoiceSql,
  haidLineSql,
  haidSaleWithinWindowJoinSql,
  testingAppointmentTypeSql,
} from '@quiver/definitions'
import { managedCareInvoiceCondition } from './billedChannel'
import { bookedChannelCaseSql } from './bookedChannel'
import {
  hearingTestEventsUnionParams,
  repurchaseEventKeysForEvents,
  sqlRankedHearingTestEvents,
} from '../vcp/vcpHearingTestEvents'
import { chunkRows } from './queryChunks'
import type { TrailingMonthWindow } from '../vcp/vcpTrailingWindow'
import { UNATTRIBUTED_LOCATION_ID } from '../vcp/vcpAttributedLocation'

export type CloseReversalRow = {
  locationId: number
  returnYear: number
  returnMonth: number
  patientType: 'new' | 'repurchase'
  opportunistic: boolean
  bookedChannel: 'private' | 'tpa'
  billedChannel: 'private' | 'tpa'
}

type LineFact = {
  orgId: number
  patientId: number
  lineId: string
  issuedOn: string
  returnedOn: string | null
  exchangedOn: string | null
  managedCare: boolean
}

type EventFact = {
  orgId: number
  patientId: number
  testDate: string
  locationId: number
  bookedChannel: 'private' | 'tpa'
  opportunistic: boolean
  patientType: 'new' | 'repurchase'
  /** 1 is the patient's first qualifying test. Later tests count only as repurchase. */
  rank?: number
}

function eventKey(event: { orgId: number; patientId: number; testDate: string }): string {
  return `${event.orgId}|${event.patientId}|${event.testDate}`
}

/**
 * Keep only the events the close consumers count.
 * A new-patient close is the first qualifying test. A later test counts only when
 * that test date is a repurchase event, and only the earliest such test in its month.
 */
export function selectCountedCloseEvents(events: readonly EventFact[]): EventFact[] {
  const kept: EventFact[] = []
  const repurchaseByMonth = new Map<string, EventFact>()
  for (const event of events) {
    const rank = event.rank ?? 1
    if (rank === 1 && event.patientType === 'new') {
      kept.push(event)
      continue
    }
    if (event.patientType !== 'repurchase') continue
    const key = `${event.orgId}|${event.patientId}|${event.testDate.slice(0, 7)}`
    const current = repurchaseByMonth.get(key)
    if (current == null || event.testDate < current.testDate) repurchaseByMonth.set(key, event)
  }
  kept.push(...repurchaseByMonth.values())
  return kept
}

function addDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.slice(0, 10).split('-').map(Number)
  const date = new Date(Date.UTC(year!, (month ?? 1) - 1, (day ?? 1) + days))
  return date.toISOString().slice(0, 10)
}

function inWindow(isoDate: string, start: string, end: string): boolean {
  return isoDate >= start && isoDate < end
}

/**
 * A close reverses only when every hearing-aid line in its sale window is taken
 * back. The reversal lands in the month of the return that completes it.
 * Lookback is unbounded. An exchange after day 89 reverses; that rule is SME-open.
 */
export function closeReversalsFromFacts(
  events: readonly EventFact[],
  lines: readonly LineFact[],
  window: {
    startDateInclusive: string
    endDateExclusive: string
    salesThroughDateExclusive: string
  },
  saleSets?: ReadonlyMap<string, readonly LineFact[]>,
): CloseReversalRow[] {
  const out: CloseReversalRow[] = []
  const counted = selectCountedCloseEvents(events)
  for (const event of counted) {
    const windowEnd = addDays(event.testDate, NEW_PATIENT_WINDOW_DAYS)
    const saleEnd =
      windowEnd < window.salesThroughDateExclusive ? windowEnd : window.salesThroughDateExclusive
    const keyed = saleSets?.get(eventKey(event))
    const set =
      keyed ??
      lines.filter(
        (line) =>
          line.orgId === event.orgId &&
          line.patientId === event.patientId &&
          line.issuedOn >= event.testDate &&
          line.issuedOn < saleEnd,
      )
    if (set.length === 0) continue
    const taken = set.filter((line) => isTakenBack(line, lines, event.testDate, saleEnd))
    if (taken.length !== set.length) continue
    const completing = taken
      .map((line) => line.returnedOn ?? line.exchangedOn)
      .filter((date): date is string => date != null)
      .sort()
      .at(-1)
    if (
      completing == null ||
      !inWindow(completing, window.startDateInclusive, window.endDateExclusive)
    ) {
      continue
    }
    const billed = set.some((line) => line.managedCare) ? 'tpa' : 'private'
    out.push({
      locationId: event.locationId,
      returnYear: Number(completing.slice(0, 4)),
      returnMonth: Number(completing.slice(5, 7)),
      patientType: event.patientType,
      opportunistic: event.opportunistic,
      bookedChannel: event.bookedChannel,
      billedChannel: billed,
    })
  }
  return out
}

function isTakenBack(
  line: LineFact,
  lines: readonly LineFact[],
  testDate: string,
  saleEnd: string,
): boolean {
  if (line.returnedOn != null) return true
  if (line.exchangedOn == null) return false
  const replacement = lines
    .filter(
      (other) =>
        other.orgId === line.orgId &&
        other.patientId === line.patientId &&
        other.lineId !== line.lineId &&
        other.issuedOn > line.exchangedOn!,
    )
    .sort((a, b) => (a.issuedOn < b.issuedOn ? -1 : a.issuedOn > b.issuedOn ? 1 : 0))[0]
  if (replacement == null) return true
  const inside = replacement.issuedOn >= testDate && replacement.issuedOn < saleEnd
  return !inside
}

export type CloseReversalLocationCounts = {
  locationId: number
  closeReversalNewCount: number
  closeReversalOpportunisticCount: number
  closeReversalRepurchaseCount: number
  closeReversalBookedTpaCount: number
  closeReversalBookedTpaBilledPrivateCount: number
  closeReversalBookedPrivateBilledTpaCount: number
}

function emptyCounts(locationId: number): CloseReversalLocationCounts {
  return {
    locationId,
    closeReversalNewCount: 0,
    closeReversalOpportunisticCount: 0,
    closeReversalRepurchaseCount: 0,
    closeReversalBookedTpaCount: 0,
    closeReversalBookedTpaBilledPrivateCount: 0,
    closeReversalBookedPrivateBilledTpaCount: 0,
  }
}

export function countCloseReversals(
  rows: readonly CloseReversalRow[],
): CloseReversalLocationCounts[] {
  const byLocation = new Map<number, CloseReversalLocationCounts>()
  for (const row of rows) {
    const cell = byLocation.get(row.locationId) ?? emptyCounts(row.locationId)
    if (row.patientType === 'new') cell.closeReversalNewCount += 1
    if (row.opportunistic) cell.closeReversalOpportunisticCount += 1
    if (row.patientType === 'repurchase') cell.closeReversalRepurchaseCount += 1
    if (row.patientType === 'new' && row.bookedChannel === 'tpa')
      cell.closeReversalBookedTpaCount += 1
    if (
      row.patientType === 'new' &&
      row.bookedChannel === 'tpa' &&
      row.billedChannel === 'private'
    ) {
      cell.closeReversalBookedTpaBilledPrivateCount += 1
    }
    if (
      row.patientType === 'new' &&
      row.bookedChannel === 'private' &&
      row.billedChannel === 'tpa'
    ) {
      cell.closeReversalBookedPrivateBilledTpaCount += 1
    }
    byLocation.set(row.locationId, cell)
  }
  return [...byLocation.values()]
}

export type CloseReversalMonthRow = {
  locationId: number
  returnYear: number
  returnMonth: number
  bookedChannel: 'private' | 'tpa'
  count: number
}

export function monthlyNewPatientReversals(
  rows: readonly CloseReversalRow[],
): CloseReversalMonthRow[] {
  const byKey = new Map<string, CloseReversalMonthRow>()
  for (const row of rows) {
    if (row.patientType !== 'new') continue
    const key = `${row.locationId}-${row.returnYear}-${row.returnMonth}-${row.bookedChannel}`
    const cell = byKey.get(key) ?? {
      locationId: row.locationId,
      returnYear: row.returnYear,
      returnMonth: row.returnMonth,
      bookedChannel: row.bookedChannel,
      count: 0,
    }
    cell.count += 1
    byKey.set(key, cell)
  }
  return [...byKey.values()]
}

async function loadReversals(
  dataSource: DataSource,
  orgIds: readonly number[],
  window: TrailingMonthWindow,
): Promise<CloseReversalRow[]> {
  if (orgIds.length === 0) return []
  const candidates = await dataSource.query<Array<{ orgId: number; patientId: number }>>(
    `
    SELECT DISTINCT invoice.org_id AS orgId, invoice.patient_id AS patientId
    FROM cdr_line_item line
    INNER JOIN cdr_invoice invoice
      ON invoice.id = line.invoice_id AND invoice.org_id = line.org_id
    WHERE line.org_id IN (?)
      AND ${activeLineSql('line')}
      AND ${haidLineSql('line')}
      AND ${countableInvoiceSql('invoice')}
      AND (
        (line.returned_at IS NOT NULL AND line.returned_at >= ? AND line.returned_at < ?)
        OR (line.returned_at IS NULL AND line.exchanged_at IS NOT NULL AND line.exchanged_at >= ? AND line.exchanged_at < ?)
      )
    `,
    [
      [...orgIds],
      window.startInclusive,
      window.endExclusive,
      window.startInclusive,
      window.endExclusive,
    ],
  )
  if (candidates.length === 0) return []
  const patientIds = [...new Set(candidates.map((row) => Number(row.patientId)))]
  const events = await dataSource.query<
    Array<{
      orgId: number
      patientId: number
      testDate: string
      locationId: string | number | null
      bookedChannel: 'private' | 'tpa'
      opportunistic: number
      rn: number
    }>
  >(
    `
    SELECT ev.org_id AS orgId, ev.patient_id AS patientId, ev.test_date AS testDate,
      COALESCE(ev.location_id, 0) AS locationId,
      ${bookedChannelCaseSql('apt')} AS bookedChannel,
      CASE
        WHEN apt.id IS NULL OR NOT (${testingAppointmentTypeSql('apt')}) THEN 1
        ELSE 0
      END AS opportunistic,
      ev.rn AS rn
    FROM (${sqlRankedHearingTestEvents()}) ev
    INNER JOIN (
      SELECT invoice.org_id, invoice.patient_id
      FROM cdr_line_item line
      INNER JOIN cdr_invoice invoice
        ON invoice.id = line.invoice_id AND invoice.org_id = line.org_id
      WHERE line.org_id IN (?)
        AND ${activeLineSql('line')}
        AND ${haidLineSql('line')}
        AND ${countableInvoiceSql('invoice')}
        AND (
          (line.returned_at IS NOT NULL AND line.returned_at >= ? AND line.returned_at < ?)
          OR (line.returned_at IS NULL AND line.exchanged_at IS NOT NULL AND line.exchanged_at >= ? AND line.exchanged_at < ?)
        )
      GROUP BY invoice.org_id, invoice.patient_id
    ) cand ON cand.org_id = ev.org_id AND cand.patient_id = ev.patient_id
    LEFT JOIN cdr_appointment_type apt
      ON apt.id = ev.appointment_type_id AND apt.org_id = ev.org_id AND apt.deactivated_at IS NULL
    `,
    [
      ...hearingTestEventsUnionParams([...orgIds]),
      [...orgIds],
      window.startInclusive,
      window.endExclusive,
      window.startInclusive,
      window.endExclusive,
    ],
  )
  const lineRows = await dataSource.query<
    Array<{
      orgId: number
      patientId: number
      lineId: string
      issuedOn: string | Date
      returnedOn: string | Date | null
      exchangedOn: string | Date | null
      managedCare: number
    }>
  >(
    `
    SELECT invoice.org_id AS orgId, invoice.patient_id AS patientId, line.id AS lineId,
      DATE(invoice.issued_at) AS issuedOn,
      DATE(line.returned_at) AS returnedOn,
      DATE(line.exchanged_at) AS exchangedOn,
      CASE WHEN ${managedCareInvoiceCondition('invoice')} THEN 1 ELSE 0 END AS managedCare
    FROM cdr_line_item line
    INNER JOIN cdr_invoice invoice
      ON invoice.id = line.invoice_id AND invoice.org_id = line.org_id
    WHERE invoice.org_id IN (?)
      AND invoice.patient_id IN (?)
      AND ${activeLineSql('line')}
      AND ${haidLineSql('line')}
      AND ${countableInvoiceSql('invoice')}
      AND invoice.issued_at IS NOT NULL
    `,
    [[...orgIds], patientIds],
  )
  const asIso = (value: string | Date | null): string | null => {
    if (value == null) return null
    if (value instanceof Date) return value.toISOString().slice(0, 10)
    return String(value).slice(0, 10)
  }
  const facts: LineFact[] = lineRows.map((row) => ({
    orgId: Number(row.orgId),
    patientId: Number(row.patientId),
    lineId: String(row.lineId),
    issuedOn: asIso(row.issuedOn) ?? '',
    returnedOn: asIso(row.returnedOn),
    exchangedOn: asIso(row.exchangedOn),
    managedCare: Number(row.managedCare) === 1,
  }))
  const ranked: EventFact[] = events.map((event) => ({
    orgId: Number(event.orgId),
    patientId: Number(event.patientId),
    testDate: asIso(event.testDate) ?? '',
    locationId: Number(event.locationId) || UNATTRIBUTED_LOCATION_ID,
    bookedChannel: event.bookedChannel === 'tpa' ? 'tpa' : 'private',
    opportunistic: Number(event.opportunistic) === 1,
    patientType: 'new',
    rank: Number(event.rn) || 1,
  }))
  const later = ranked.filter((event) => (event.rank ?? 1) > 1)
  const repurchaseKeys = await repurchaseEventKeysForEvents(
    dataSource,
    [...orgIds],
    later.map((event) => ({ patientId: event.patientId, testDate: event.testDate })),
  )
  for (const event of ranked) {
    const repurchaseKey = `${event.patientId}|${event.testDate.slice(0, 10)}`
    if ((event.rank ?? 1) > 1 && repurchaseKeys.has(repurchaseKey)) event.patientType = 'repurchase'
  }
  const counted = selectCountedCloseEvents(ranked)
  if (counted.length === 0) return []
  const saleJoin = haidSaleWithinWindowJoinSql({
    testAlias: 'ev',
    testDateColumn: 'test_date',
    salesThroughDateExclusive: window.salesThroughDateExclusive,
  })
  const saleSets = new Map<string, LineFact[]>()
  for (const chunk of chunkRows(counted, 3)) {
    const eventSql = chunk
      .map(() => 'SELECT ? AS org_id, ? AS patient_id, ? AS test_date')
      .join(' UNION ALL ')
    const saleRows = await dataSource.query<
      Array<{
        orgId: number
        patientId: number
        testDate: string | Date
        lineId: string
        issuedOn: string | Date
        returnedOn: string | Date | null
        exchangedOn: string | Date | null
        managedCare: number
      }>
    >(
      `
      SELECT ev.org_id AS orgId, ev.patient_id AS patientId, ev.test_date AS testDate,
        line.id AS lineId,
        DATE(invoice.issued_at) AS issuedOn,
        DATE(line.returned_at) AS returnedOn,
        DATE(line.exchanged_at) AS exchangedOn,
        CASE WHEN ${managedCareInvoiceCondition('invoice')} THEN 1 ELSE 0 END AS managedCare
      FROM (${eventSql}) ev
      ${saleJoin.sql}
      `,
      [
        ...chunk.flatMap((event) => [event.orgId, event.patientId, event.testDate]),
        ...saleJoin.binds,
      ],
    )
    for (const row of saleRows) {
      const line: LineFact = {
        orgId: Number(row.orgId),
        patientId: Number(row.patientId),
        lineId: String(row.lineId),
        issuedOn: asIso(row.issuedOn) ?? '',
        returnedOn: asIso(row.returnedOn),
        exchangedOn: asIso(row.exchangedOn),
        managedCare: Number(row.managedCare) === 1,
      }
      const key = eventKey({
        orgId: line.orgId,
        patientId: line.patientId,
        testDate: asIso(row.testDate) ?? '',
      })
      const set = saleSets.get(key) ?? []
      set.push(line)
      saleSets.set(key, set)
    }
  }
  return closeReversalsFromFacts(counted, facts, window, saleSets)
}

function scopeRows(
  rows: CloseReversalRow[],
  locationIds: readonly number[] | undefined,
): CloseReversalRow[] {
  if (locationIds == null) return rows
  const allowed = new Set(locationIds)
  return rows.filter((row) => allowed.has(row.locationId))
}

export async function queryCloseReversalsByLocation(
  dataSource: DataSource,
  params: {
    orgIds: readonly number[]
    window: TrailingMonthWindow
    locationIds?: readonly number[]
  },
): Promise<CloseReversalLocationCounts[]> {
  const rows = scopeRows(
    await loadReversals(dataSource, params.orgIds, params.window),
    params.locationIds,
  )
  return countCloseReversals(rows)
}

export async function queryCloseReversalsByLocationMonthly(
  dataSource: DataSource,
  params: {
    orgIds: readonly number[]
    window: TrailingMonthWindow
    locationIds?: readonly number[]
  },
): Promise<CloseReversalMonthRow[]> {
  const rows = scopeRows(
    await loadReversals(dataSource, params.orgIds, params.window),
    params.locationIds,
  )
  return monthlyNewPatientReversals(rows)
}
