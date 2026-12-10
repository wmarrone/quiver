import { noticeDeadline } from '@/components/operational/opsSignals'
import { parseDateInput } from '@/lib/format'
import { daysUntilIsoDate } from '@quiver/types'

export type UpcomingDueLabel = 'Notice deadline' | 'Renewal' | 'End date' | 'Expires'

export type UpcomingDueDate = {
  readonly isoDate: string
  readonly label: UpcomingDueLabel
}

/** Fixed reference date so readability checks never depend on the wall clock. */
const READABILITY_CHECK_DATE = new Date(Date.UTC(2000, 0, 1))

function readableIsoDate(value: string | null | undefined): string | null {
  if (value == null) return null
  const trimmed = value.trim()
  if (trimmed.length === 0) return null
  if (daysUntilIsoDate(trimmed, READABILITY_CHECK_DATE) == null) return null
  const dateOnly = trimmed.slice(0, 10)
  return parseDateInput(dateOnly) != null ? dateOnly : null
}

export type ContractUpcomingDueInput = {
  endDate: string | null | undefined
  renewalDate: string | null | undefined
  cancellationNoticeDays: number | null | undefined
}

export function upcomingContractDue(contract: ContractUpcomingDueInput): UpcomingDueDate | null {
  const endDate = readableIsoDate(contract.endDate)
  const renewalDate = readableIsoDate(contract.renewalDate)
  const noticeDays = contract.cancellationNoticeDays
  // Enforce noticeDays >= 1 before calling noticeDeadline, which returns endDate for 0
  // and stays unchanged for the attention panel and KPI strip.
  const noticeDate =
    endDate != null && noticeDays != null && Number.isFinite(noticeDays) && noticeDays >= 1
      ? readableIsoDate(noticeDeadline({ endDate, cancellationNoticeDays: noticeDays }))
      : null

  // Tie order: Notice deadline, then Renewal, then End date.
  const candidates: UpcomingDueDate[] = []
  if (noticeDate != null) candidates.push({ isoDate: noticeDate, label: 'Notice deadline' })
  if (renewalDate != null) candidates.push({ isoDate: renewalDate, label: 'Renewal' })
  if (endDate != null) candidates.push({ isoDate: endDate, label: 'End date' })

  let earliest: UpcomingDueDate | null = null
  for (const candidate of candidates) {
    if (earliest == null || candidate.isoDate < earliest.isoDate) {
      earliest = candidate
    }
  }
  return earliest
}

export type LicenseUpcomingDueInput = {
  expirationDate: string | null | undefined
  renewalDate: string | null | undefined
}

export function upcomingLicenseDue(license: LicenseUpcomingDueInput): UpcomingDueDate | null {
  const expirationDate = readableIsoDate(license.expirationDate)
  if (expirationDate != null) return { isoDate: expirationDate, label: 'Expires' }
  const renewalDate = readableIsoDate(license.renewalDate)
  if (renewalDate != null) return { isoDate: renewalDate, label: 'Renewal' }
  return null
}
