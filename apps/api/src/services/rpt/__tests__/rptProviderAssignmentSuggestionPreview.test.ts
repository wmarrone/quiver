import { describe, expect, it } from 'vitest'
import type { DataSource } from 'typeorm'
import { CdrAppointmentType } from '../../../entities/CdrAppointmentType'
import { CdrEhrUser } from '../../../entities/CdrEhrUser'
import { CdrVisit } from '../../../entities/CdrVisit'
import { Location } from '../../../entities/Location'
import { LocationHours } from '../../../entities/LocationHours'
import { RptProviderLocationAssignment } from '../../../entities/RptProviderLocationAssignment'
import { createRptProviderAssignmentSuggestionService } from '../rptProviderAssignmentSuggestionService'
import { twelveWeekWindow } from '../rptProviderAssignmentSuggestionMath'

const AS_OF = new Date('2026-09-16T18:00:00.000Z')

type VisitRow = {
  locationId: number
  providerEhrUserId: number | null
  scheduledAt: Date
  scheduledEndAt: Date | null
  appointmentTypeId: number | null
  apiSourceUpdatedAt: Date | null
  csvSourceUpdatedAt: Date | null
  sharedFieldsSourceUpdatedAt: Date | null
  defaultDurationSeconds: number | null
}

type PreviewLocation = {
  id: number
  slug: string
  name: string
  timeZone: string | null
  openedOn: string | null
  operatingSchedule: number | null
}

function mondayDates(): Date[] {
  return ['2026-08-17', '2026-08-24', '2026-08-31', '2026-09-07'].map(
    (day) => new Date(`${day}T09:00:00.000Z`),
  )
}

function csvVisits(dayCount: number, providerEhrUserId: number | null, locationId = 7): VisitRow[] {
  const rows: VisitRow[] = []
  for (const monday of mondayDates()) {
    for (let offset = 0; offset < dayCount; offset += 1) {
      const scheduledAt = new Date(monday.getTime() + offset * 24 * 60 * 60 * 1000)
      rows.push({
        locationId,
        providerEhrUserId,
        scheduledAt,
        scheduledEndAt: new Date(scheduledAt.getTime() + 8 * 60 * 60 * 1000),
        appointmentTypeId: null,
        apiSourceUpdatedAt: null,
        csvSourceUpdatedAt: new Date('2026-08-01T00:00:00.000Z'),
        sharedFieldsSourceUpdatedAt: new Date('2026-08-01T00:00:00.000Z'),
        defaultDurationSeconds: 3600,
      })
    }
  }
  return rows
}

class VisitBuilder {
  readonly steps: { kind: string; sql: string; params?: Record<string, unknown> }[] = []
  readonly selects: string[] = []

  constructor(
    private readonly visits: VisitRow[],
    private readonly firstRows: { locationId: number; firstScheduledAt: Date }[],
    private readonly builders: VisitBuilder[],
  ) {}

  where(sql: string, params?: Record<string, unknown>) {
    this.steps.push({ kind: 'where', sql, params })
    return this
  }

  andWhere(sql: string, params?: Record<string, unknown>) {
    this.steps.push({ kind: 'andWhere', sql, params })
    return this
  }

  select(_sql: string, alias?: string) {
    this.selects.push(alias ?? _sql)
    return this
  }

  addSelect(_sql: string, alias?: string) {
    this.selects.push(alias ?? _sql)
    return this
  }

  leftJoin() {
    return this
  }

  groupBy() {
    return this
  }

  limit() {
    this.steps.push({ kind: 'limit', sql: 'limit' })
    return this
  }

  async getRawMany() {
    this.builders.push(this)
    if (this.selects.includes('firstScheduledAt')) return this.firstRows
    return this.visits
  }

  async getCount() {
    this.builders.push(this)
    return 3
  }
}

function statusesOf(builder: VisitBuilder): string[] {
  const step = builder.steps.find((row) => row.sql.includes('v.status'))
  return (step?.params?.statuses as string[] | undefined) ?? []
}

function scopedIds(builder: VisitBuilder): number[] | null {
  const step = builder.steps.find(
    (row) => row.params?.scopedLocationIds != null || row.params?.locationIds != null,
  )
  const ids = (step?.params?.scopedLocationIds ?? step?.params?.locationIds) as number[] | undefined
  return ids ?? null
}

async function preview(args: {
  locations: PreviewLocation[]
  staff?: object[]
  visits?: VisitRow[]
  firstRows?: { locationId: number; firstScheduledAt: Date }[]
  hours?: object[]
  locationIds?: number[] | null
}) {
  const builders: VisitBuilder[] = []
  const visits = args.visits ?? []
  const firstRows = args.firstRows ?? []
  const dataSource = {
    getRepository(entity: unknown) {
      if (entity === CdrVisit) {
        return {
          createQueryBuilder() {
            return new VisitBuilder(visits, firstRows, builders)
          },
        }
      }
      if (entity === Location) return { find: async () => args.locations }
      if (entity === CdrEhrUser) return { find: async () => args.staff ?? [] }
      if (entity === LocationHours) return { find: async () => args.hours ?? [] }
      if (entity === RptProviderLocationAssignment) return { find: async () => [] }
      if (entity === CdrAppointmentType) return { find: async () => [] }
      throw new Error('unexpected repository')
    },
  } as unknown as DataSource

  const result = await createRptProviderAssignmentSuggestionService(dataSource).preview({
    orgId: 10,
    locationIds: args.locationIds === undefined ? null : args.locationIds,
    unrestrictedNonclinical: true,
    asOf: AS_OF,
  })
  return { result, builders }
}

const north: PreviewLocation = {
  id: 7,
  slug: 'north',
  name: 'North',
  timeZone: 'America/Chicago',
  openedOn: null,
  operatingSchedule: null,
}

const staff = [
  {
    id: 4,
    slug: 'doc-1',
    isProvider: false,
    givenName: 'Pat',
    familyName: 'Lee',
    fullName: null,
    title: null,
  },
]

describe('rpt setup suggestion preview', () => {
  it('excludes canceled visits and includes no-show visits in the status filter', async () => {
    const { builders } = await preview({
      locations: [north],
      staff,
      visits: csvVisits(1, 4),
      locationIds: [7],
    })
    const visitQuery = builders[0]!
    expect(statusesOf(visitQuery)).toContain('no_show')
    expect(statusesOf(visitQuery)).not.toContain('canceled')
    expect(statusesOf(visitQuery)).not.toContain('draft')
    expect(statusesOf(visitQuery)).not.toContain('rescheduled')
    const scopeAt = visitQuery.steps.findIndex((step) => step.params?.scopedLocationIds != null)
    const limitAt = visitQuery.steps.findIndex((step) => step.kind === 'limit')
    expect(scopeAt).toBeGreaterThanOrEqual(0)
    expect(scopeAt).toBeLessThan(limitAt)
  })

  it('uses the first observed visit month as effectiveStart and five weekdays as full-time', async () => {
    const { result } = await preview({
      locations: [north],
      staff,
      visits: csvVisits(5, 4),
      firstRows: [{ locationId: 7, firstScheduledAt: new Date('2024-03-18T15:00:00.000Z') }],
    })
    expect(result.locations[0]?.proposedOperatingSchedule).toBe('full_time')
    expect(result.locations[0]?.hoursAction).toBe('replace')
    expect(result.assignments[0]?.effectiveStart).toBe('2024-03-01')
  })

  it('maps two counted weekdays to part-time', async () => {
    const { result } = await preview({
      locations: [north],
      staff,
      visits: csvVisits(2, 4),
    })
    expect(result.locations[0]?.proposedOperatingSchedule).toBe('part_time')
    expect(result.locations[0]?.weekdayWindows).toHaveLength(2)
  })

  it('suggests location hours when visits have no provider id and does not invent a provider', async () => {
    const { result } = await preview({
      locations: [north],
      staff,
      visits: csvVisits(5, null),
    })
    expect(result.providerCandidates).toEqual([])
    expect(result.assignments).toEqual([])
    expect(result.locations[0]?.weekdayWindows.length).toBeGreaterThan(0)
    expect(result.diagnostics.missingProviderIdCount).toBeGreaterThan(0)
    expect(result.diagnostics.staffedVisitCount).toBe(0)
  })

  it('skips hours when a counted weekday has no close time', async () => {
    const visits = csvVisits(1, 4).map((row) => ({
      ...row,
      scheduledEndAt: null,
      defaultDurationSeconds: null,
    }))
    const { result } = await preview({ locations: [north], staff, visits })
    expect(result.locations[0]?.weekdayWindows[0]?.closesAt).toBeNull()
    expect(result.locations[0]?.hoursAction).toBe('skip')
  })

  it('skips hours and schedule when both are already stored', async () => {
    const { result } = await preview({
      locations: [{ ...north, operatingSchedule: 1 }],
      staff,
      visits: csvVisits(5, 4),
      hours: [
        {
          id: 1,
          locationId: 7,
          dayOfWeek: 1,
          opensAt: '09:00:00',
          closesAt: '17:00:00',
          isClosed: false,
        },
      ],
    })
    expect(result.locations[0]?.hoursAction).toBe('skip')
    expect(result.locations[0]?.scheduleAction).toBe('skip')
  })

  it('hides another unit and scopes visit and walk-in queries before the row cap', async () => {
    const south: PreviewLocation = { ...north, id: 8, slug: 'south', name: 'South' }
    const { result, builders } = await preview({
      locations: [north, south],
      staff,
      visits: [...csvVisits(1, 4, 7), ...csvVisits(1, 4, 8)],
      locationIds: [7],
    })
    expect(result.locations.map((row) => row.locationSlug)).toEqual(['north'])
    const visitQuery = builders.find((builder) => builder.steps.some((step) => step.kind === 'limit'))!
    const startedAt = builders.find((builder) => !builder.selects.includes('firstScheduledAt') && !builder.steps.some((step) => step.kind === 'limit'))!
    expect(scopedIds(visitQuery)).toEqual([7])
    expect(scopedIds(startedAt)).toEqual([7])
    const scopeAt = visitQuery.steps.findIndex((step) => step.params?.scopedLocationIds != null)
    const limitAt = visitQuery.steps.findIndex((step) => step.kind === 'limit')
    expect(scopeAt).toBeLessThan(limitAt)
  })

  it('does not scan the org when the unit scope is empty', async () => {
    const { result, builders } = await preview({
      locations: [north],
      visits: csvVisits(1, 4),
      locationIds: [],
    })
    expect(result.locations).toEqual([])
    expect(builders).toHaveLength(1)
    expect(scopedIds(builders[0]!)).toEqual([-1])
  })

  it('reports each location window and a union org window', async () => {
    const pacific: PreviewLocation = {
      ...north,
      id: 8,
      slug: 'west',
      name: 'West',
      timeZone: 'America/Los_Angeles',
    }
    const { result } = await preview({ locations: [north, pacific], visits: [] })
    const chicago = twelveWeekWindow(AS_OF, 'America/Chicago')
    const la = twelveWeekWindow(AS_OF, 'America/Los_Angeles')
    const northPreview = result.locations.find((row) => row.locationSlug === 'north')!
    const westPreview = result.locations.find((row) => row.locationSlug === 'west')!
    expect(northPreview.windowStart).toBe(chicago.startInclusive.toISOString())
    expect(northPreview.windowEnd).toBe(chicago.endExclusive.toISOString())
    expect(westPreview.windowEnd).toBe(la.endExclusive.toISOString())
    expect(result.windowStart).toBe(chicago.startInclusive.toISOString())
    expect(result.windowEnd).toBe(la.endExclusive.toISOString())
  })
})
