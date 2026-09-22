import { In, IsNull, type DataSource, type EntityManager } from 'typeorm'
import {
  OPERATING_SCHEDULE_BY_CODE,
  OPERATING_SCHEDULE_BY_KEY,
  RPT_SUGGESTION_ELIGIBLE_STATUSES,
  RPT_SUGGESTION_LOOKBACK_WEEKS,
  RPT_SUGGESTION_PAIR_HOUR_FLOOR,
  RPT_SUGGESTION_PROVIDER_WEEK_FLOOR,
  RPT_SUGGESTION_VISIT_ROW_CAP,
  RPT_SUGGESTION_WEEKDAY_WEEK_FLOOR,
  isQuiverAppointmentTypeKey,
  isUsTimeZoneId,
  type ApplyRptSetupSuggestionsRequest,
  type ApplyRptSetupSuggestionsResponse,
  type LocationHoursEntry,
  type OperatingScheduleKey,
  type RptSetupSuggestionsResponse,
  type RptSuggestionClockSource,
  type RptSuggestionTimeZoneSource,
  type UsTimeZoneId,
} from '@quiver/types'
import { CdrAppointmentType } from '../../entities/CdrAppointmentType'
import { CdrEhrUser } from '../../entities/CdrEhrUser'
import { CdrVisit } from '../../entities/CdrVisit'
import { Location } from '../../entities/Location'
import { LocationHours } from '../../entities/LocationHours'
import { RptProviderLocationAssignment } from '../../entities/RptProviderLocationAssignment'
import { linkMembershipToEhrUserByEmail } from '../cdr/cdrEhrUserService'
import { resolveEffectiveOpenedOn } from '../locations/locationOpeningDateService'
import { resolveCivilTimeZone } from '../time/civilDate'
import { findOverlappingAssignment } from './rptProviderAssignmentOverlap'
import {
  computeWeekdayEnvelopes,
  distinctWeekCount,
  guessQuiverAppointmentTypeKey,
  operatingScheduleKeyForCountedDays,
  twelveWeekWindow,
  visitClockSource,
  visitToEnvelopePoint,
  weeklyHoursFromWindows,
  type SuggestionVisitRow,
} from './rptProviderAssignmentSuggestionMath'
import {
  addCalendarMonths,
  createRptProviderHoursService,
  parseCalendarMonth,
} from './rptProviderHoursService'

export class AssignmentOverlapError extends Error {
  constructor(message = 'An overlapping assignment already exists for this provider and location') {
    super(message)
    this.name = 'AssignmentOverlapError'
  }
}

export class SetupSuggestionNotFoundError extends Error {
  constructor(message = 'Not found') {
    super(message)
    this.name = 'SetupSuggestionNotFoundError'
  }
}

export class AssignmentNotProviderError extends Error {
  constructor(message = 'Provider must be marked as a provider before an assignment can be saved') {
    super(message)
    this.name = 'AssignmentNotProviderError'
  }
}

type PreviewArgs = {
  orgId: number
  locationIds: number[] | null
  timeZoneByLocationSlug?: Readonly<Record<string, string>>
  unrestrictedNonclinical: boolean
  asOf?: Date
}

function formatTimeToHhMm(value: string | null): string | null {
  if (value == null || value === '') return null
  const m = /^(\d{2}):(\d{2})/.exec(value)
  return m != null ? `${m[1]}:${m[2]}` : null
}

function hhMmToMysqlTime(value: string | null): string | null {
  if (value == null) return null
  return value.length === 5 ? `${value}:00` : value
}

function hoursToEntries(rows: LocationHours[]): LocationHoursEntry[] {
  return rows
    .slice()
    .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.id - b.id)
    .map((h) => ({
      dayOfWeek: h.dayOfWeek,
      opensAt: formatTimeToHhMm(h.opensAt),
      closesAt: formatTimeToHhMm(h.closesAt),
      isClosed: Boolean(h.isClosed),
    }))
}

export function mergeLocationHours(
  existing: readonly LocationHoursEntry[],
  proposed: readonly LocationHoursEntry[],
): LocationHoursEntry[] {
  const proposedDays = new Set(proposed.map((h) => h.dayOfWeek))
  return [
    ...existing.filter((h) => !proposedDays.has(h.dayOfWeek)),
    ...proposed,
  ].sort((a, b) => a.dayOfWeek - b.dayOfWeek || (a.opensAt ?? '').localeCompare(b.opensAt ?? ''))
}

function providerDisplayName(user: CdrEhrUser): string | null {
  const composed = [user.givenName, user.familyName].filter(Boolean).join(' ')
  return user.fullName ?? (composed || null)
}

function asUsTimeZone(value: string): UsTimeZoneId {
  return value as UsTimeZoneId
}

function parseRawDate(value: Date | string | null | undefined): Date | null {
  if (value == null) return null
  const parsed = value instanceof Date ? value : new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

export class RptProviderAssignmentSuggestionService {
  constructor(private readonly dataSource: DataSource) {}

  async preview(args: PreviewArgs): Promise<RptSetupSuggestionsResponse> {
    const asOf = args.asOf ?? new Date()
    const locations = (
      await this.dataSource.getRepository(Location).find({
        where: { orgId: args.orgId, deactivatedAt: IsNull() },
        order: { name: 'ASC', id: 'ASC' },
      })
    ).filter((location) => args.locationIds == null || args.locationIds.includes(location.id))

    const staff = await this.dataSource.getRepository(CdrEhrUser).find({
      where: { orgId: args.orgId, deactivatedAt: IsNull() },
    })
    const staffById = new Map(staff.map((row) => [row.id, row]))
    const locationById = new Map(locations.map((row) => [row.id, row]))

    const resolved = locations.map((location) => {
      const override = args.timeZoneByLocationSlug?.[location.slug]
      let timeZone = resolveCivilTimeZone(location.timeZone)
      let timeZoneSource: RptSuggestionTimeZoneSource = location.timeZone != null && isUsTimeZoneId(location.timeZone)
        ? 'stored'
        : 'fallback'
      if (override != null && isUsTimeZoneId(override)) {
        timeZone = override
        timeZoneSource = 'override'
      }
      return { location, timeZone, timeZoneSource, window: twelveWeekWindow(asOf, timeZone) }
    })

    let queryStart = asOf
    let queryEnd = asOf
    if (resolved.length > 0) {
      queryStart = resolved.reduce(
        (min, row) => (row.window.startInclusive < min ? row.window.startInclusive : min),
        resolved[0]!.window.startInclusive,
      )
      queryEnd = resolved.reduce(
        (max, row) => (row.window.endExclusive > max ? row.window.endExclusive : max),
        resolved[0]!.window.endExclusive,
      )
    } else {
      const fallback = twelveWeekWindow(asOf, resolveCivilTimeZone(null))
      queryStart = fallback.startInclusive
      queryEnd = fallback.endExclusive
    }

    const visitQuery = this.dataSource
      .getRepository(CdrVisit)
      .createQueryBuilder('v')
      .leftJoin(CdrAppointmentType, 't', 't.id = v.appointmentTypeId')
      .select('v.locationId', 'locationId')
      .addSelect('v.providerEhrUserId', 'providerEhrUserId')
      .addSelect('v.scheduledAt', 'scheduledAt')
      .addSelect('v.scheduledEndAt', 'scheduledEndAt')
      .addSelect('v.appointmentTypeId', 'appointmentTypeId')
      .addSelect('v.apiSourceUpdatedAt', 'apiSourceUpdatedAt')
      .addSelect('v.csvSourceUpdatedAt', 'csvSourceUpdatedAt')
      .addSelect('v.sharedFieldsSourceUpdatedAt', 'sharedFieldsSourceUpdatedAt')
      .addSelect('t.defaultDurationSeconds', 'defaultDurationSeconds')
      .where('v.orgId = :orgId', { orgId: args.orgId })
      .andWhere('v.deactivatedAt IS NULL')
      .andWhere('v.scheduledAt IS NOT NULL')
      .andWhere('v.locationId IS NOT NULL')
      .andWhere('v.scheduledAt >= :queryStart', { queryStart })
      .andWhere('v.scheduledAt < :queryEnd', { queryEnd })
      .andWhere('v.status IN (:...statuses)', { statuses: [...RPT_SUGGESTION_ELIGIBLE_STATUSES] })
    if (args.locationIds != null) {
      visitQuery.andWhere('v.locationId IN (:...scopedLocationIds)', {
        scopedLocationIds: args.locationIds.length > 0 ? args.locationIds : [-1],
      })
    }
    const rawVisits = await visitQuery
      .limit(RPT_SUGGESTION_VISIT_ROW_CAP + 1)
      .getRawMany<{
        locationId: number | string
        providerEhrUserId: number | string | null
        scheduledAt: Date | string
        scheduledEndAt: Date | string | null
        appointmentTypeId: number | string | null
        apiSourceUpdatedAt: Date | string | null
        csvSourceUpdatedAt: Date | string | null
        sharedFieldsSourceUpdatedAt: Date | string | null
        defaultDurationSeconds: number | string | null
      }>()

    const rowCapHit = rawVisits.length > RPT_SUGGESTION_VISIT_ROW_CAP
    const visitRows: SuggestionVisitRow[] = rawVisits.slice(0, RPT_SUGGESTION_VISIT_ROW_CAP).flatMap((row) => {
      const scheduledAt = parseRawDate(row.scheduledAt)
      if (scheduledAt == null) return []
      return [
        {
          locationId: Number(row.locationId),
          providerEhrUserId: row.providerEhrUserId == null ? null : Number(row.providerEhrUserId),
          scheduledAt,
          scheduledEndAt: parseRawDate(row.scheduledEndAt),
          appointmentTypeId: row.appointmentTypeId == null ? null : Number(row.appointmentTypeId),
          apiSourceUpdatedAt: parseRawDate(row.apiSourceUpdatedAt),
          csvSourceUpdatedAt: parseRawDate(row.csvSourceUpdatedAt),
          sharedFieldsSourceUpdatedAt: parseRawDate(row.sharedFieldsSourceUpdatedAt),
          defaultDurationSeconds:
            row.defaultDurationSeconds == null ? null : Number(row.defaultDurationSeconds),
        },
      ]
    })

    const startedAtOnlyCount =
      locations.length === 0
        ? 0
        : await this.dataSource
            .getRepository(CdrVisit)
            .createQueryBuilder('v')
            .where('v.orgId = :orgId', { orgId: args.orgId })
            .andWhere('v.deactivatedAt IS NULL')
            .andWhere('v.scheduledAt IS NULL')
            .andWhere('v.startedAt IS NOT NULL')
            .andWhere('v.locationId IN (:...locationIds)', { locationIds: locations.map((l) => l.id) })
            .andWhere('v.startedAt >= :queryStart', { queryStart })
            .andWhere('v.startedAt < :queryEnd', { queryEnd })
            .andWhere('v.status IN (:...statuses)', { statuses: [...RPT_SUGGESTION_ELIGIBLE_STATUSES] })
            .getCount()

    const firstScheduledByLocationId = new Map<number, Date>()
    if (locations.length > 0) {
      const firstRows = await this.dataSource
        .getRepository(CdrVisit)
        .createQueryBuilder('v')
        .select('v.locationId', 'locationId')
        .addSelect('MIN(v.scheduledAt)', 'firstScheduledAt')
        .where('v.orgId = :orgId', { orgId: args.orgId })
        .andWhere('v.locationId IN (:...locationIds)', { locationIds: locations.map((l) => l.id) })
        .andWhere('v.deactivatedAt IS NULL')
        .andWhere('v.scheduledAt IS NOT NULL')
        .groupBy('v.locationId')
        .getRawMany<{ locationId: number; firstScheduledAt: Date | string }>()
      for (const row of firstRows) {
        const parsed = parseRawDate(row.firstScheduledAt)
        if (parsed != null) firstScheduledByLocationId.set(Number(row.locationId), parsed)
      }
    }

    const hoursByLocationId = new Map<number, LocationHours[]>()
    if (locations.length > 0) {
      const hoursRows = await this.dataSource.getRepository(LocationHours).find({
        where: { locationId: In(locations.map((l) => l.id)) },
        order: { dayOfWeek: 'ASC', id: 'ASC' },
      })
      for (const row of hoursRows) {
        const list = hoursByLocationId.get(row.locationId) ?? []
        list.push(row)
        hoursByLocationId.set(row.locationId, list)
      }
    }

    const assignments = await this.dataSource.getRepository(RptProviderLocationAssignment).find({
      where: { orgId: args.orgId, deactivatedAt: IsNull() },
    })
    const assignmentByPair = new Map(
      assignments.map((row) => [`${row.cdrEhrUserId}:${row.locationId}`, row]),
    )

    const appointmentTypes = await this.dataSource.getRepository(CdrAppointmentType).find({
      where: { orgId: args.orgId, deactivatedAt: IsNull() },
      order: { name: 'ASC', id: 'ASC' },
    })

    const typeVisitCounts = new Map<number, number>()
    let eligibleVisitCount = 0
    let staffedVisitCount = 0
    let missingProviderIdCount = 0
    let noEndStampCount = 0

    const sitePoints = new Map<number, ReturnType<typeof visitToEnvelopePoint>[]>(
      locations.map((l) => [l.id, []]),
    )
    const staffPoints = new Map<string, ReturnType<typeof visitToEnvelopePoint>[]>()
    const clockSourcesByLocation = new Map<number, Set<RptSuggestionClockSource>>()

    for (const visit of visitRows) {
      const resolvedLoc = resolved.find((r) => r.location.id === visit.locationId)
      if (resolvedLoc == null) continue
      if (visit.scheduledAt < resolvedLoc.window.startInclusive || visit.scheduledAt >= resolvedLoc.window.endExclusive) {
        continue
      }
      const location = locationById.get(visit.locationId)
      if (location == null) continue

      eligibleVisitCount += 1
      const point = visitToEnvelopePoint(visit, resolvedLoc.timeZone)
      if (point.noEndStamp) noEndStampCount += 1
      sitePoints.get(visit.locationId)?.push(point)

      const clocks = clockSourcesByLocation.get(visit.locationId) ?? new Set()
      clocks.add(visitClockSource(visit))
      clockSourcesByLocation.set(visit.locationId, clocks)

      if (visit.appointmentTypeId != null) {
        typeVisitCounts.set(visit.appointmentTypeId, (typeVisitCounts.get(visit.appointmentTypeId) ?? 0) + 1)
      }

      if (visit.providerEhrUserId == null) {
        missingProviderIdCount += 1
        continue
      }
      const provider = staffById.get(visit.providerEhrUserId)
      if (provider == null) continue
      staffedVisitCount += 1
      const key = `${visit.providerEhrUserId}:${visit.locationId}`
      const list = staffPoints.get(key) ?? []
      list.push(point)
      staffPoints.set(key, list)
    }

    const providerAgg = new Map<
      number,
      { visitCount: number; weeks: Set<string>; locationNames: Set<string> }
    >()
    for (const [key, points] of staffPoints) {
      const [providerIdRaw, locationIdRaw] = key.split(':')
      const providerId = Number(providerIdRaw)
      const locationId = Number(locationIdRaw)
      const location = locationById.get(locationId)
      const provider = staffById.get(providerId)
      if (location == null || provider == null) continue
      let agg = providerAgg.get(providerId)
      if (agg == null) {
        agg = { visitCount: 0, weeks: new Set(), locationNames: new Set() }
        providerAgg.set(providerId, agg)
      }
      agg.visitCount += points.length
      for (const point of points) agg.weeks.add(point.weekKey)
      agg.locationNames.add(location.name)
    }

    const providerCandidates = [...providerAgg.entries()]
      .map(([id, agg]) => {
        const user = staffById.get(id)!
        const weeksObserved = agg.weeks.size
        return {
          slug: user.slug,
          name: providerDisplayName(user),
          title: user.title,
          visitCount: agg.visitCount,
          weeksObserved,
          locationNames: [...agg.locationNames].sort(),
          isProvider: user.isProvider,
          defaultChecked: !user.isProvider && weeksObserved >= RPT_SUGGESTION_PROVIDER_WEEK_FLOOR,
        }
      })
      .sort((a, b) => (a.name ?? a.slug).localeCompare(b.name ?? b.slug))

    const locationPreviews = resolved.map(({ location, timeZone, timeZoneSource, window }) => {
      const points = sitePoints.get(location.id) ?? []
      const weekdayWindows = computeWeekdayEnvelopes(points, RPT_SUGGESTION_WEEKDAY_WEEK_FLOOR)
      const existingWindows = hoursToEntries(hoursByLocationId.get(location.id) ?? [])
      const proposedDays = new Set(weekdayWindows.map((w) => w.dayOfWeek))
      const existingWindowsThatWouldChange = existingWindows.filter(
        (w) => !w.isClosed && proposedDays.has(w.dayOfWeek),
      )
      const hasOpenHours = existingWindows.some((w) => !w.isClosed)
      const writableWindows = weekdayWindows.filter((w) => w.opensAt != null && w.closesAt != null)
      const firstScheduled = firstScheduledByLocationId.get(location.id) ?? null
      const proposedOpenedOn = resolveEffectiveOpenedOn(location.openedOn, firstScheduled)
      const storedSchedule =
        location.operatingSchedule != null
          ? (OPERATING_SCHEDULE_BY_CODE.get(location.operatingSchedule)?.key ?? null)
          : null
      const proposedOperatingSchedule: OperatingScheduleKey | null = operatingScheduleKeyForCountedDays(
        weekdayWindows.length,
      )
      const clocks = [...(clockSourcesByLocation.get(location.id) ?? [])]
      return {
        locationSlug: location.slug,
        locationName: location.name,
        timeZone: asUsTimeZone(timeZone),
        timeZoneSource,
        clockSources: clocks,
        mixedChannel: clocks.length > 1,
        proposedOpenedOn,
        storedOpenedOn: location.openedOn,
        proposedOperatingSchedule,
        storedOperatingSchedule: storedSchedule,
        weekdayWindows,
        existingWindows,
        existingWindowsThatWouldChange,
        hoursAction: hasOpenHours || writableWindows.length === 0 ? ('skip' as const) : ('replace' as const),
        scheduleAction: storedSchedule != null ? ('skip' as const) : ('replace' as const),
        windowStart: window.startInclusive.toISOString(),
        windowEnd: window.endExclusive.toISOString(),
      }
    })

    const appointmentTypePreviews = appointmentTypes.map((type) => {
      const mapped = type.quiverAppointmentTypeKey
      const currentKey = mapped != null && isQuiverAppointmentTypeKey(mapped) ? mapped : null
      const suggestedKey = currentKey ?? guessQuiverAppointmentTypeKey(type.name)
      return {
        slug: type.slug,
        name: type.name,
        visitCount: typeVisitCounts.get(type.id) ?? 0,
        currentKey,
        suggestedKey,
        action: currentKey != null ? ('skip' as const) : ('replace' as const),
      }
    })

    const assignmentPreviews = [...staffPoints.entries()].flatMap(([key, points]) => {
      const [providerIdRaw, locationIdRaw] = key.split(':')
      const provider = staffById.get(Number(providerIdRaw))
      const location = locationById.get(Number(locationIdRaw))
      if (provider == null || location == null) return []
      const weekdayWindows = computeWeekdayEnvelopes(points, RPT_SUGGESTION_WEEKDAY_WEEK_FLOOR)
      const weeklyHours = weeklyHoursFromWindows(weekdayWindows)
      if (weekdayWindows.length === 0) return []
      const existing = assignmentByPair.get(`${provider.id}:${location.id}`) ?? null
      const firstScheduled = firstScheduledByLocationId.get(location.id) ?? null
      const effectiveStart = resolveEffectiveOpenedOn(location.openedOn, firstScheduled) ?? monthStartUtc(asOf)
      const belowFloor = weeklyHours < RPT_SUGGESTION_PAIR_HOUR_FLOOR
      const weeksObserved = distinctWeekCount(points)
      return [
        {
          locationSlug: location.slug,
          locationName: location.name,
          providerSlug: provider.slug,
          providerName: providerDisplayName(provider),
          weeklyHours,
          weekdayWindows,
          effectiveStart,
          existingAssignmentSlug: existing?.slug ?? null,
          belowFloor,
          defaultChecked:
            (provider.isProvider || weeksObserved >= RPT_SUGGESTION_PROVIDER_WEEK_FLOOR) && !belowFloor && existing == null,
          action: existing != null ? ('skip' as const) : ('replace' as const),
        },
      ]
    })

    const orgWindow =
      resolved.length === 0
        ? twelveWeekWindow(asOf, resolveCivilTimeZone(null))
        : {
            startInclusive: resolved.reduce(
              (min, row) => (row.window.startInclusive < min ? row.window.startInclusive : min),
              resolved[0]!.window.startInclusive,
            ),
            endExclusive: resolved.reduce(
              (max, row) => (row.window.endExclusive > max ? row.window.endExclusive : max),
              resolved[0]!.window.endExclusive,
            ),
          }

    return {
      windowStart: orgWindow.startInclusive.toISOString(),
      windowEnd: orgWindow.endExclusive.toISOString(),
      lookbackWeeks: RPT_SUGGESTION_LOOKBACK_WEEKS,
      unrestrictedNonclinical: args.unrestrictedNonclinical,
      providerCandidates,
      locations: locationPreviews,
      appointmentTypes: appointmentTypePreviews,
      assignments: assignmentPreviews.sort((a, b) =>
        `${a.locationName}${a.providerName}`.localeCompare(`${b.locationName}${b.providerName}`),
      ),
      diagnostics: {
        eligibleVisitCount,
        staffedVisitCount,
        missingProviderIdCount,
        noEndStampCount,
        startedAtOnlyCount,
        rowCapHit,
        rowCap: RPT_SUGGESTION_VISIT_ROW_CAP,
      },
    }
  }

  async apply(
    orgId: number,
    body: ApplyRptSetupSuggestionsRequest,
    opts: { locationIds: number[] | null },
  ): Promise<ApplyRptSetupSuggestionsResponse> {
    const hoursService = createRptProviderHoursService(this.dataSource)
    const counts: ApplyRptSetupSuggestionsResponse = {
      providersConfirmed: 0,
      locationsUpdated: 0,
      appointmentTypesUpdated: 0,
      assignmentsCreated: 0,
      assignmentsPatched: 0,
    }
    const materializeTargets = new Map<number, string>()

    const asOf = new Date()
    await this.dataSource.transaction(async (em) => {
      const confirmSlugs = new Set(body.confirmProviderSlugs ?? [])
      if (confirmSlugs.size > 0) {
        for (const slug of confirmSlugs) {
          const existing = await em.getRepository(CdrEhrUser).findOne({
            where: { orgId, slug, deactivatedAt: IsNull() },
          })
          if (existing == null) {
            throw new SetupSuggestionNotFoundError('Provider not found')
          }
          existing.isProvider = true
          existing.isProviderOverridden = true
          const saved = await em.getRepository(CdrEhrUser).save(existing)
          await linkMembershipToEhrUserByEmail(em, orgId, saved)
          counts.providersConfirmed += 1
        }
      }

      if (body.locations != null) {
        for (const patch of body.locations) {
          const location = await requireActiveLocation(em, orgId, patch.locationSlug, opts.locationIds)
          let changed = false
          if (patch.timeZone != null && location.timeZone !== patch.timeZone) {
            location.timeZone = patch.timeZone
            changed = true
          }
          if (patch.openedOn != null && (location.openedOn == null || location.openedOn.length === 0)) {
            location.openedOn = patch.openedOn
            changed = true
          }
          if (patch.scheduleAction === 'replace' && patch.operatingSchedule != null) {
            const code = OPERATING_SCHEDULE_BY_KEY.get(patch.operatingSchedule)?.code
            if (code != null && location.operatingSchedule !== code) {
              location.operatingSchedule = code
              changed = true
            }
          }
          if (changed) {
            await em.getRepository(Location).save(location)
          }
          if (patch.hoursAction === 'replace' && patch.hours != null) {
            const existing = hoursToEntries(
              await em.getRepository(LocationHours).find({ where: { locationId: location.id } }),
            )
            const merged = mergeLocationHours(existing, patch.hours)
            await replaceMergedHours(em, location.id, merged)
            changed = true
          }
          if (changed) {
            counts.locationsUpdated += 1
            if (location.openedOn != null) {
              materializeTargets.set(location.id, location.openedOn)
            }
          }
        }
      }

      if (body.appointmentTypes != null) {
        for (const row of body.appointmentTypes) {
          const type = await em.getRepository(CdrAppointmentType).findOne({
            where: { orgId, slug: row.slug, deactivatedAt: IsNull() },
          })
          if (type == null) {
            throw new SetupSuggestionNotFoundError('Appointment type not found')
          }
          if (row.action === 'skip') continue
          if (type.quiverAppointmentTypeKey != null && type.quiverAppointmentTypeKey === row.quiverAppointmentTypeKey) {
            continue
          }
          type.quiverAppointmentTypeKey = row.quiverAppointmentTypeKey
          await em.getRepository(CdrAppointmentType).save(type)
          counts.appointmentTypesUpdated += 1
        }
      }

      if (body.assignments != null) {
        for (const row of body.assignments) {
          const location = await requireActiveLocation(em, orgId, row.locationSlug, opts.locationIds)
          const provider = await em.getRepository(CdrEhrUser).findOne({
            where: { orgId, slug: row.providerSlug, deactivatedAt: IsNull() },
          })
          if (provider == null) {
            throw new SetupSuggestionNotFoundError('Provider not found')
          }
          if (row.action === 'skip') continue
          if (!provider.isProvider && !confirmSlugs.has(provider.slug)) {
            throw new AssignmentNotProviderError()
          }

          const existing = await em.getRepository(RptProviderLocationAssignment).findOne({
            where: {
              orgId,
              locationId: location.id,
              cdrEhrUserId: provider.id,
              deactivatedAt: IsNull(),
            },
          })

          const overlap = await findOverlappingAssignment({
            dataSource: em,
            orgId,
            locationId: location.id,
            cdrEhrUserId: provider.id,
            effectiveStart: row.effectiveStart,
            effectiveEnd: row.effectiveEnd ?? null,
            excludeSlug: existing?.slug,
          })
          if (overlap != null) {
            throw new AssignmentOverlapError()
          }

          if (existing != null) {
            existing.weeklyHours = row.weeklyHours.toFixed(2)
            existing.effectiveStart = row.effectiveStart
            existing.effectiveEnd = row.effectiveEnd ?? null
            await em.getRepository(RptProviderLocationAssignment).save(existing)
            counts.assignmentsPatched += 1
          } else {
            const created = em.getRepository(RptProviderLocationAssignment).create({
              orgId,
              locationId: location.id,
              cdrEhrUserId: provider.id,
              weeklyHours: row.weeklyHours.toFixed(2),
              effectiveStart: row.effectiveStart,
              effectiveEnd: row.effectiveEnd ?? null,
              deactivatedAt: null,
            })
            await em.getRepository(RptProviderLocationAssignment).save(created)
            counts.assignmentsCreated += 1
          }
          const current = materializeTargets.get(location.id)
          if (current == null || row.effectiveStart < current) {
            materializeTargets.set(location.id, row.effectiveStart)
          }
        }
      }

      const to = addCalendarMonths(
        { year: asOf.getUTCFullYear(), month: asOf.getUTCMonth() + 1 },
        MATERIALIZE_FORWARD_MONTHS,
      )
      for (const [locationId, fromDate] of materializeTargets) {
        await hoursService.materializeMonthsInRange(
          orgId,
          locationId,
          boundedMaterializeFrom(fromDate, asOf),
          to,
          em,
        )
      }
    })

    return counts
  }
}

const MATERIALIZE_TRAILING_MONTHS = 12
const MATERIALIZE_FORWARD_MONTHS = 23

function boundedMaterializeFrom(effectiveStart: string, asOf: Date): { year: number; month: number } {
  const requested = parseCalendarMonth(effectiveStart.slice(0, 7))
  const current = { year: asOf.getUTCFullYear(), month: asOf.getUTCMonth() + 1 }
  const trailingStart = addCalendarMonths(current, -(MATERIALIZE_TRAILING_MONTHS - 1))
  if (requested == null) return trailingStart
  const requestedIndex = requested.year * 12 + requested.month
  const trailingIndex = trailingStart.year * 12 + trailingStart.month
  return requestedIndex > trailingIndex ? requested : trailingStart
}

async function requireActiveLocation(
  em: EntityManager,
  orgId: number,
  slug: string,
  locationIds: number[] | null,
): Promise<Location> {
  const location = await em.getRepository(Location).findOne({
    where: { orgId, slug, deactivatedAt: IsNull() },
  })
  if (location == null || (locationIds != null && !locationIds.includes(location.id))) {
    throw new SetupSuggestionNotFoundError('Location not found')
  }
  return location
}

async function replaceMergedHours(
  em: EntityManager,
  locationId: number,
  hours: LocationHoursEntry[],
): Promise<void> {
  await em.getRepository(LocationHours).delete({ locationId })
  if (hours.length === 0) return
  const repo = em.getRepository(LocationHours)
  await repo.save(
    hours.map((h) =>
      repo.create({
        locationId,
        dayOfWeek: h.dayOfWeek,
        opensAt: h.isClosed ? null : hhMmToMysqlTime(h.opensAt),
        closesAt: h.isClosed ? null : hhMmToMysqlTime(h.closesAt),
        isClosed: h.isClosed,
      }),
    ),
  )
}

function monthStartUtc(asOf: Date): string {
  return `${asOf.toISOString().slice(0, 7)}-01`
}

export function createRptProviderAssignmentSuggestionService(
  dataSource: DataSource,
): RptProviderAssignmentSuggestionService {
  return new RptProviderAssignmentSuggestionService(dataSource)
}
