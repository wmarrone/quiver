import {
  LAUNCH_LOOKUP_MAX_TODAYS_VISITS,
  isSameCalendarDayInZone,
  resolvePresenterTimeZone,
  type CdrLaunchLookupResponse,
  type CdrLaunchLookupVisitItem,
} from '@quiver/types'
import { isLiveVisitForPatient } from '../liveVisit'
import { isExcludedVisitStatus } from '../visitStatus'

export interface CdrLaunchLookupVisitRecord {
  slug: string
  patientId: number
  deactivatedAt: Date | null
  scheduledAt: Date | null
  status: string | null
  locationTimeZone: string | null
  appointmentTypeName: string | null
}

export interface CdrLaunchLookupStore {
  findActivePatient(
    orgId: number,
    patientSlug: string,
  ): Promise<{ id: number; slug: string } | null>
  findOrgEhrSystem(orgId: number): Promise<number | null>
  findVisitByEhrId(
    orgId: number,
    ehrSystem: number,
    ehrId: string,
  ): Promise<CdrLaunchLookupVisitRecord | null>
  listPatientVisitsInWindow(
    orgId: number,
    patientId: number,
    windowStart: Date,
    windowEnd: Date,
  ): Promise<CdrLaunchLookupVisitRecord[]>
}

export type CdrLaunchLookupOutcome =
  | { kind: 'not_found' }
  | {
      kind: 'ok'
      patientId: number
      patientSlug: string
      response: CdrLaunchLookupResponse
    }

export interface CdrLaunchLookupService {
  lookup(params: {
    orgId: number
    patientSlug: string
    appointmentId: string | null
    workspaceAvailable: boolean
  }): Promise<CdrLaunchLookupOutcome>
}

const MS_PER_DAY = 24 * 60 * 60 * 1000

/** UTC calendar day +/- 1 day covers every IANA zone (UTC-12..UTC+14) and 25-hour DST days. */
function utcDayBoundingWindow(now: Date): { windowStart: Date; windowEnd: Date } {
  const startOfUtcDay = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  return {
    windowStart: new Date(startOfUtcDay - MS_PER_DAY),
    windowEnd: new Date(startOfUtcDay + 2 * MS_PER_DAY - 1),
  }
}

function toVisitItem(row: CdrLaunchLookupVisitRecord, timeZone: string): CdrLaunchLookupVisitItem {
  return {
    slug: row.slug,
    scheduledAt: row.scheduledAt?.toISOString() ?? null,
    timeZone,
    appointmentTypeName: row.appointmentTypeName,
    status: row.status,
  }
}

export function createCdrLaunchLookupService(
  store: CdrLaunchLookupStore,
  clock: () => Date = () => new Date(),
): CdrLaunchLookupService {
  return {
    async lookup(params): Promise<CdrLaunchLookupOutcome> {
      const patient = await store.findActivePatient(params.orgId, params.patientSlug)
      if (patient == null) return { kind: 'not_found' }

      if (!params.workspaceAvailable) {
        return {
          kind: 'ok',
          patientId: patient.id,
          patientSlug: patient.slug,
          response: {
            workspaceAvailable: false,
            visit: null,
            todaysVisits: [],
          },
        }
      }

      const now = clock()
      const nowIso = now.toISOString()

      let matchedVisit: CdrLaunchLookupVisitItem | null = null
      if (params.appointmentId != null) {
        const ehrSystem = await store.findOrgEhrSystem(params.orgId)
        if (ehrSystem != null) {
          const row = await store.findVisitByEhrId(params.orgId, ehrSystem, params.appointmentId)
          if (
            row != null &&
            isLiveVisitForPatient(row, patient.id) &&
            !isExcludedVisitStatus(row.status)
          ) {
            const timeZone = resolvePresenterTimeZone(row.locationTimeZone)
            matchedVisit = toVisitItem(row, timeZone)
          }
        }
      }

      const { windowStart, windowEnd } = utcDayBoundingWindow(now)
      const candidates = await store.listPatientVisitsInWindow(
        params.orgId,
        patient.id,
        windowStart,
        windowEnd,
      )

      const todays: Array<{ scheduledMs: number; item: CdrLaunchLookupVisitItem }> = []
      for (const row of candidates) {
        // Deliberate defense-in-depth after the store's liveVisitWhere SQL filter (also guards fake stores).
        if (!isLiveVisitForPatient(row, patient.id)) continue
        if (isExcludedVisitStatus(row.status)) continue
        if (row.scheduledAt == null) continue
        const check = isSameCalendarDayInZone(
          row.scheduledAt.toISOString(),
          nowIso,
          row.locationTimeZone,
        )
        if (!check.sameDay) continue
        todays.push({
          scheduledMs: row.scheduledAt.getTime(),
          item: toVisitItem(row, check.timeZone),
        })
      }

      todays.sort((a, b) =>
        a.scheduledMs !== b.scheduledMs
          ? a.scheduledMs - b.scheduledMs
          : a.item.slug.localeCompare(b.item.slug),
      )

      return {
        kind: 'ok',
        patientId: patient.id,
        patientSlug: patient.slug,
        response: {
          workspaceAvailable: true,
          visit: matchedVisit,
          todaysVisits: todays.slice(0, LAUNCH_LOOKUP_MAX_TODAYS_VISITS).map((entry) => entry.item),
        },
      }
    },
  }
}
