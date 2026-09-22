import type { ClinicTypeKey } from '../clinicTypes.js'
import type { LocationTenureKey } from '../locationTenures.js'
import type { LocationType } from '../locationType.js'
import type { OperatingScheduleKey } from '../operatingSchedules.js'
import type { OperationalStatusKey } from '../operationalStatuses.js'
import type { PhoneTypeKey } from '../phoneTypes.js'
import type { ScheduledWorkItemResponse } from '../scheduledWork.js'
import type { UsTimeZoneId } from '../timeZones.js'

/** One open/closed window for a day of week (times as `HH:MM`). */
export type LocationHoursEntry = {
  dayOfWeek: number
  opensAt: string | null
  closesAt: string | null
  isClosed: boolean
}

/** HTTP API DTOs for `/api/locations`. */
export type LocationResponse = {
  id: number
  slug: string
  orgId: number
  /** Owning practice org slug (for aggregated network lists). */
  ownerOrgSlug: string
  /** Owning practice display name. */
  ownerName: string
  /** Owning practice `EHR_SYSTEMS` code; null when unset. */
  ownerEhrSystem: number | null
  /** Owning practice vendor practice id; null when unset. */
  ownerEhrPracticeId: string | null
  name: string
  type: LocationType
  addressLine1: string | null
  addressLine2: string | null
  city: string | null
  state: string | null
  postalCode: string | null
  country: string
  phone: string | null
  phoneExt: string | null
  phoneType: PhoneTypeKey | null
  email: string | null
  clinicType: ClinicTypeKey | null
  fax: string | null
  website: string | null
  taxId: string | null
  squareFootage: number | null
  treatmentRoomCount: number | null
  internalCode: string | null
  timeZone: UsTimeZoneId | null
  tenure: LocationTenureKey | null
  hasMortgage: boolean | null
  occupiedSince: string | null
  operatingSchedule: OperatingScheduleKey | null
  operationalStatus: OperationalStatusKey | null
  acquiredDate: string | null
  hours: LocationHoursEntry[]
  openedOn: string | null
  /** Non-overlapping operating unit within the owning practice; null when unassigned. */
  operatingUnitSlug: string | null
  /** Overlapping location tags assigned to this site (filter-only). */
  tagSlugs: string[]
  deactivatedAt: string | null
  createdAt: string
  updatedAt: string
  /** EHR clinic links when the list/get hydrates them. Absent on older payloads. */
  ehrLinks?: LocationEhrLinkResponse[]
  /**
   * Set on location update when a time-zone change queued visit-date recompute.
   * Facilities-only sessions read this from the save response; they cannot call
   * the reporting status route.
   */
  backgroundWork?: ScheduledWorkItemResponse | null
}

export type LocationEhrLinkResponse = {
  slug: string
  locationSlug: string
  ehrId: string
  ehrName: string | null
  isCdrPrimary: boolean
  deactivatedAt: string | null
}

export type AttachLocationEhrLinkRequest = {
  ehrId?: string
  sourceLocationSlug?: string
}

export type MergeLocationRequest = {
  survivorSlug: string
}

export type LocationMergeResponse = {
  runSlug: string
}

export type LocationMergeRunResponse = {
  slug: string
  status: string
  startedAt: string
  finishedAt: string | null
  recordsWritten: number
  fatal: string | null
  rowCounts: Record<string, number> | null
}

export type LocationEhrLinkListResponse = {
  items: LocationEhrLinkResponse[]
}

export type CreateLocationRequest = {
  name: string
  type: LocationType
  addressLine1?: string | null
  addressLine2?: string | null
  city?: string | null
  state?: string | null
  postalCode?: string | null
  country?: string
  phone?: string | null
  phoneExt?: string | null
  phoneType?: PhoneTypeKey | null
  email?: string | null
  clinicType?: ClinicTypeKey | null
  fax?: string | null
  website?: string | null
  taxId?: string | null
  squareFootage?: number | null
  treatmentRoomCount?: number | null
  internalCode?: string | null
  timeZone?: UsTimeZoneId | null
  tenure?: LocationTenureKey | null
  hasMortgage?: boolean | null
  occupiedSince?: string | null
  operatingSchedule?: OperatingScheduleKey | null
  operationalStatus?: OperationalStatusKey | null
  acquiredDate?: string | null
  hours?: LocationHoursEntry[]
  openedOn?: string | null
  /** Assign to an operating unit in the owning practice; null clears. */
  operatingUnitSlug?: string | null
  /** Replace tag membership (omit leaves unchanged). */
  tagSlugs?: string[]
  /** When operating as a Network, target practice in portfolio scope. */
  ownerPracticeSlug?: string | null
  orgId?: number
}

export type PatchLocationRequest = {
  name?: string
  type?: LocationType
  addressLine1?: string | null
  addressLine2?: string | null
  city?: string | null
  state?: string | null
  postalCode?: string | null
  country?: string
  phone?: string | null
  phoneExt?: string | null
  phoneType?: PhoneTypeKey | null
  email?: string | null
  clinicType?: ClinicTypeKey | null
  fax?: string | null
  website?: string | null
  taxId?: string | null
  squareFootage?: number | null
  treatmentRoomCount?: number | null
  internalCode?: string | null
  timeZone?: UsTimeZoneId | null
  tenure?: LocationTenureKey | null
  hasMortgage?: boolean | null
  occupiedSince?: string | null
  operatingSchedule?: OperatingScheduleKey | null
  operationalStatus?: OperationalStatusKey | null
  acquiredDate?: string | null
  hours?: LocationHoursEntry[]
  openedOn?: string | null
  /** Assign to an operating unit in the owning practice; null clears. */
  operatingUnitSlug?: string | null
  /** Replace tag membership (omit leaves unchanged). */
  tagSlugs?: string[]
  orgId?: never
}
