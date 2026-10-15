import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { DataSource, EntityTarget, FindManyOptions, ObjectLiteral } from 'typeorm'
import { FindOperator } from 'typeorm'
import type { MarketingSupportListCriteria } from '@quiver/types'
import { CdrLineItem } from '../../../entities/CdrLineItem'
import { CdrPatient } from '../../../entities/CdrPatient'
import { CdrPatientDevice } from '../../../entities/CdrPatientDevice'
import { CdrVisit } from '../../../entities/CdrVisit'
import { activePatientSql, isActivePatient } from '../../cdr/activePatient'
import { MarketingSupportListMembership } from '../../../entities/MarketingSupportListMembership'
import { evaluateMatch } from '../evaluateMatch.js'
import {
  MARKETING_CANDIDATE_PAGE_SIZE,
  MARKETING_CANDIDATE_SCAN_CEILING,
  MarketingPreviewClosedError,
  MarketingScanCeilingError,
  forEachCandidatePage,
  loadCandidateGraphs,
} from '../loadCandidateGraphs.js'

const HOME_ORG = 7
const OTHER_ORG = 9
const LIST_ID = 40
const T = new Date('2026-09-18T12:00:00.000Z')

const delayCriteria: MarketingSupportListCriteria = {
  version: 1,
  all: [{ type: 'event_delay', event: 'fitting_completed', delayDays: 45 }],
}

const ageCriteria: MarketingSupportListCriteria = {
  version: 1,
  all: [
    { type: 'appointment_status', status: 'completed' },
    { type: 'age_min', years: 18 },
  ],
}

const notReturnedCriteria: MarketingSupportListCriteria = {
  version: 1,
  all: [{ type: 'not_returned' }],
}

const typeIncludeCriteria: MarketingSupportListCriteria = {
  version: 1,
  all: [{ type: 'appointment_types', mode: 'include', quiverKeys: ['fitting'] }],
}

type Row = Record<string, unknown>

function operatorType(value: FindOperator<unknown>): string {
  return value.type
}

function operatorValues(value: FindOperator<unknown>): unknown[] {
  const inner = value.value
  if (Array.isArray(inner)) return inner
  if (inner instanceof FindOperator) return operatorValues(inner)
  return inner === undefined ? [] : [inner]
}

function matchesClause(expected: unknown, actual: unknown): boolean {
  if (expected instanceof FindOperator) {
    const type = operatorType(expected)
    if (type === 'isNull') return actual == null
    if (type === 'moreThan') return typeof actual === 'number' && actual > Number(expected.value)
    if (type === 'in') {
      const values = operatorValues(expected)
      return values.includes(actual) || values.includes(String(actual))
    }
    throw new Error(`Unsupported FindOperator type: ${type}`)
  }
  return actual === expected
}

function matchesWhere(row: Row, where: ObjectLiteral | ObjectLiteral[] | undefined): boolean {
  if (where == null) return true
  const clauses = Array.isArray(where) ? where : [where]
  return clauses.some((clause) =>
    Object.entries(clause).every(([key, expected]) => matchesClause(expected, row[key])),
  )
}

function compareOrder(a: unknown, b: unknown): number {
  if (a == null && b == null) return 0
  if (a == null) return -1
  if (b == null) return 1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return String(a).localeCompare(String(b), 'en')
}

function applyFind(rows: Row[], options: FindManyOptions<ObjectLiteral> | undefined): Row[] {
  let out = rows.filter((row) => matchesWhere(row, options?.where as ObjectLiteral | undefined))
  const order = options?.order
  if (order != null) {
    const keys = Object.entries(order) as Array<[string, 'ASC' | 'DESC']>
    out = [...out].sort((a, b) => {
      for (const [key, dir] of keys) {
        const cmp = compareOrder(a[key], b[key])
        if (cmp !== 0) return dir === 'DESC' ? -cmp : cmp
      }
      return 0
    })
  }
  if (options?.skip != null) {
    out = out.slice(options.skip)
  }
  if (options?.take != null) {
    out = out.slice(0, options.take)
  }
  return out
}

function matchesPatientClause(row: Row, clause: string, params?: Record<string, unknown>): boolean {
  if (clause === activePatientSql('patient')) {
    return isActivePatient({
      ehrSystem: typeof row.ehrSystem === 'number' ? row.ehrSystem : null,
      deactivatedAt: row.deactivatedAt instanceof Date ? row.deactivatedAt : null,
      noahDeletedAt: row.noahDeletedAt instanceof Date ? row.noahDeletedAt : null,
      noahMergedIntoPatientId:
        typeof row.noahMergedIntoPatientId === 'number' ? row.noahMergedIntoPatientId : null,
    })
  }
  if (clause.includes('.orgId = :orgId')) return row.orgId === params?.orgId
  if (clause.includes('.id > :lastId')) return Number(row.id) > Number(params?.lastId)
  if (clause.includes('.id IN (:...ids)')) {
    const ids = params?.ids
    return Array.isArray(ids) && ids.includes(row.id)
  }
  return true
}

function patientQueryBuilder(rows: Row[]) {
  const filters: Array<(row: Row) => boolean> = []
  let limit: number | null = null
  const qb = {
    where(clause: string, params?: Record<string, unknown>) {
      filters.push((row) => matchesPatientClause(row, clause, params))
      return qb
    },
    andWhere(clause: string, params?: Record<string, unknown>) {
      filters.push((row) => matchesPatientClause(row, clause, params))
      return qb
    },
    orderBy() {
      return qb
    },
    take(n: number) {
      limit = n
      return qb
    },
    async getMany() {
      const matched = rows
        .filter((row) => filters.every((fn) => fn(row)))
        .sort((a, b) => Number(a.id) - Number(b.id))
      return limit == null ? matched : matched.slice(0, limit)
    },
    async getCount() {
      return rows.filter((row) => filters.every((fn) => fn(row))).length
    },
  }
  return qb
}

function fakeDataSource(tables: {
  patients: Row[]
  visits: Row[]
  devices: Row[]
  lines: Row[]
  memberships: Row[]
}): DataSource {
  const getRepository = (entity: unknown) => {
    const rows =
      entity === CdrPatient
        ? tables.patients
        : entity === CdrVisit
          ? tables.visits
          : entity === CdrPatientDevice
            ? tables.devices
            : entity === CdrLineItem
              ? tables.lines
              : entity === MarketingSupportListMembership
                ? tables.memberships
                : null
    if (rows == null) {
      throw new Error(`Unexpected repository: ${String(entity)}`)
    }
    return {
      find: async (options?: FindManyOptions<ObjectLiteral>) => applyFind(rows, options),
      count: async (options?: FindManyOptions<ObjectLiteral>) =>
        applyFind(rows, { where: options?.where }).length,
      createQueryBuilder: () => patientQueryBuilder(rows),
    }
  }
  return { getRepository } as unknown as DataSource
}

function slug(prefix: string): string {
  return `${prefix}${'a'.repeat(Math.max(0, 24 - prefix.length))}`.slice(0, 24)
}

function patientRow(overrides: Row): Row {
  return {
    givenName: 'Pat',
    familyName: 'Home',
    preferredName: null,
    displayFullName: null,
    dateOfBirth: '1980-01-15',
    email: null,
    phone: null,
    city: null,
    state: null,
    postalCode: null,
    doNotEmail: false,
    doNotMessage: false,
    deactivatedAt: null,
    ...overrides,
  }
}

function visitRow(overrides: Row): Row {
  return {
    status: 'completed',
    scheduledAt: new Date('2026-08-04T15:00:00.000Z'),
    endedAt: new Date('2026-08-04T16:00:00.000Z'),
    visitAnchorAt: new Date('2026-08-04T15:00:00.000Z'),
    deactivatedAt: null,
    appointmentType: { quiverAppointmentTypeKey: 'fitting', name: 'Fitting' },
    location: { name: 'Main' },
    providerEhrUser: { givenName: 'Pat', familyName: 'Provider' },
    ...overrides,
  }
}

function deviceRow(overrides: Row): Row {
  return {
    typeCode: 'HAID',
    observedAt: new Date('2026-08-04T16:00:00.000Z'),
    isInUse: true,
    deactivatedAt: null,
    discardedAt: null,
    lineItemId: null,
    ...overrides,
  }
}

describe('loadCandidateGraphs org scope (R3.3 / R10.5)', () => {
  it('cannot see other-org patients, visits, or devices — including same numeric patientId', async () => {
    const homePatient = patientRow({
      id: 1,
      orgId: HOME_ORG,
      slug: slug('home-patient'),
      displayFullName: 'Home Patient',
    })
    const otherPatient = patientRow({
      id: 2,
      orgId: OTHER_ORG,
      slug: slug('other-patient'),
      familyName: 'Other',
      displayFullName: 'Other Patient',
    })
    const ds = fakeDataSource({
      patients: [homePatient, otherPatient],
      visits: [
        visitRow({
          id: '10',
          orgId: HOME_ORG,
          patientId: 1,
          slug: slug('home-visit'),
        }),
        visitRow({
          id: '11',
          orgId: OTHER_ORG,
          patientId: 2,
          slug: slug('other-visit'),
        }),
        visitRow({
          id: '12',
          orgId: OTHER_ORG,
          patientId: 1,
          slug: slug('leaky-visit'),
          appointmentType: { quiverAppointmentTypeKey: 'testing', name: 'Consult' },
        }),
      ],
      devices: [
        deviceRow({
          id: 20,
          orgId: HOME_ORG,
          patientId: 1,
          slug: slug('home-device'),
          lineItemId: '30',
        }),
        deviceRow({
          id: 21,
          orgId: OTHER_ORG,
          patientId: 2,
          slug: slug('other-device'),
        }),
        deviceRow({
          id: 22,
          orgId: OTHER_ORG,
          patientId: 1,
          slug: slug('leaky-device'),
        }),
      ],
      lines: [
        {
          id: '30',
          orgId: HOME_ORG,
          returnedAt: null,
          deliveredAt: new Date('2026-08-04T16:00:00.000Z'),
        },
        {
          id: '31',
          orgId: OTHER_ORG,
          returnedAt: null,
          deliveredAt: new Date('2026-08-04T16:00:00.000Z'),
        },
      ],
      memberships: [
        { orgId: OTHER_ORG, listId: LIST_ID, patientId: 1, deactivatedAt: null },
        { orgId: HOME_ORG, listId: LIST_ID, patientId: 1, deactivatedAt: null },
      ],
    })

    const loaded = await loadCandidateGraphs(ds, HOME_ORG, LIST_ID)
    expect(loaded.graphs).toHaveLength(1)
    expect(loaded.graphs[0]?.patient.slug).toBe(slug('home-patient'))
    expect(loaded.graphs[0]?.visits.map((v) => v.slug)).toEqual([slug('home-visit')])
    expect(loaded.graphs[0]?.devices.map((d) => d.slug)).toEqual([slug('home-device')])
    expect(loaded.graphs[0]?.liveMembershipOnThisList).toBe(true)
  })

  it('does not mark live membership from another org’s list row', async () => {
    const ds = fakeDataSource({
      patients: [patientRow({ id: 1, orgId: HOME_ORG, slug: slug('home-patient') })],
      visits: [],
      devices: [],
      lines: [],
      memberships: [{ orgId: OTHER_ORG, listId: LIST_ID, patientId: 1, deactivatedAt: null }],
    })
    const loaded = await loadCandidateGraphs(ds, HOME_ORG, LIST_ID)
    expect(loaded.graphs[0]?.liveMembershipOnThisList).toBe(false)
  })
})

describe('loadCandidateGraphs scan ceiling (R0.4)', () => {
  it('throws when the org has more patients than the ceiling — no quiet short count', async () => {
    const patients = Array.from({ length: MARKETING_CANDIDATE_SCAN_CEILING + 1 }, (_, i) =>
      patientRow({
        id: i + 1,
        orgId: HOME_ORG,
        slug: slug(`p${i + 1}`),
        familyName: `P${i + 1}`,
      }),
    )
    const ds = fakeDataSource({
      patients,
      visits: [],
      devices: [],
      lines: [],
      memberships: [],
    })

    await expect(loadCandidateGraphs(ds, HOME_ORG, null)).rejects.toBeInstanceOf(
      MarketingScanCeilingError,
    )
  })

  it('returns every patient when the org is under the ceiling', async () => {
    const ds = fakeDataSource({
      patients: [
        patientRow({ id: 1, orgId: HOME_ORG, slug: slug('one') }),
        patientRow({ id: 2, orgId: HOME_ORG, slug: slug('two') }),
      ],
      visits: [],
      devices: [],
      lines: [],
      memberships: [],
    })
    const loaded = await loadCandidateGraphs(ds, HOME_ORG, null)
    expect(loaded.graphs).toHaveLength(2)
  })
})

describe('loadCandidateGraphs does not apply business predicates (B1)', () => {
  it('over-fetches patients that evaluateMatch later excludes for delay, age, not-returned, and type include', async () => {
    const teen = patientRow({
      id: 1,
      orgId: HOME_ORG,
      slug: slug('teen'),
      dateOfBirth: '2009-09-19',
      displayFullName: 'Teen Patient',
    })
    const recentFit = patientRow({
      id: 2,
      orgId: HOME_ORG,
      slug: slug('recent-fit'),
      displayFullName: 'Recent Fit',
    })
    const returnedHa = patientRow({
      id: 3,
      orgId: HOME_ORG,
      slug: slug('returned-ha'),
      displayFullName: 'Returned HA',
    })
    const consultOnly = patientRow({
      id: 4,
      orgId: HOME_ORG,
      slug: slug('consult-only'),
      displayFullName: 'Consult Only',
    })
    const ds = fakeDataSource({
      patients: [teen, recentFit, returnedHa, consultOnly],
      visits: [
        visitRow({
          id: '101',
          orgId: HOME_ORG,
          patientId: 1,
          slug: slug('teen-visit'),
          appointmentType: { quiverAppointmentTypeKey: 'testing', name: 'Consult' },
        }),
        visitRow({
          id: '102',
          orgId: HOME_ORG,
          patientId: 2,
          slug: slug('yesterday-fit'),
          scheduledAt: new Date('2026-09-17T15:00:00.000Z'),
          endedAt: new Date('2026-09-17T16:00:00.000Z'),
          visitAnchorAt: new Date('2026-09-17T15:00:00.000Z'),
        }),
        visitRow({
          id: '103',
          orgId: HOME_ORG,
          patientId: 3,
          slug: slug('fit-with-return'),
        }),
        visitRow({
          id: '104',
          orgId: HOME_ORG,
          patientId: 4,
          slug: slug('consult-visit'),
          appointmentType: { quiverAppointmentTypeKey: 'testing', name: 'Consult' },
        }),
      ],
      devices: [
        deviceRow({
          id: 201,
          orgId: HOME_ORG,
          patientId: 3,
          slug: slug('returned-dev'),
          deactivatedAt: new Date('2026-09-01T00:00:00.000Z'),
          lineItemId: '301',
        }),
      ],
      lines: [
        {
          id: '301',
          orgId: HOME_ORG,
          returnedAt: new Date('2026-09-01T00:00:00.000Z'),
          deliveredAt: new Date('2026-08-04T16:00:00.000Z'),
        },
      ],
      memberships: [],
    })

    const loaded = await loadCandidateGraphs(ds, HOME_ORG, null)
    const slugs = loaded.graphs.map((g) => g.patient.slug)
    expect(slugs).toEqual([
      slug('teen'),
      slug('recent-fit'),
      slug('returned-ha'),
      slug('consult-only'),
    ])
    const bySlug = new Map(loaded.graphs.map((g) => [g.patient.slug, g]))
    expect(
      evaluateMatch(bySlug.get(slug('teen'))!, ageCriteria, T, { streamDedupe: false }).matched,
    ).toBe(false)
    expect(
      evaluateMatch(bySlug.get(slug('recent-fit'))!, delayCriteria, T, { streamDedupe: false })
        .matched,
    ).toBe(false)
    expect(
      evaluateMatch(bySlug.get(slug('returned-ha'))!, notReturnedCriteria, T, {
        streamDedupe: false,
      }).matched,
    ).toBe(false)
    expect(
      evaluateMatch(bySlug.get(slug('consult-only'))!, typeIncludeCriteria, T, {
        streamDedupe: false,
      }).matched,
    ).toBe(false)
  })

  it('walks id greater than the last id and can stop after a page', async () => {
    const count = MARKETING_CANDIDATE_PAGE_SIZE + 2
    const patients = Array.from({ length: count }, (_, i) =>
      patientRow({
        id: i + 1,
        orgId: HOME_ORG,
        slug: slug(`p${i}`),
      }),
    )
    const ds = fakeDataSource({
      patients,
      visits: [],
      devices: [],
      lines: [],
      memberships: [],
    })
    const seen: number[] = []
    await forEachCandidatePage(ds, HOME_ORG, null, async (graphs) => {
      seen.push(...graphs.map((g) => g.patient.id))
      return false
    })
    expect(seen).toEqual(Array.from({ length: MARKETING_CANDIDATE_PAGE_SIZE }, (_, i) => i + 1))

    const all: number[] = []
    await forEachCandidatePage(ds, HOME_ORG, null, async (graphs) => {
      all.push(...graphs.map((g) => g.patient.id))
    })
    expect(all).toEqual(Array.from({ length: count }, (_, i) => i + 1))
  })

  it('does not load the next page after the preview connection closes', async () => {
    const count = MARKETING_CANDIDATE_PAGE_SIZE + 2
    const patients = Array.from({ length: count }, (_, i) =>
      patientRow({
        id: i + 1,
        orgId: HOME_ORG,
        slug: slug(`p${i}`),
      }),
    )
    const base = fakeDataSource({
      patients,
      visits: [],
      devices: [],
      lines: [],
      memberships: [],
    })
    let patientFinds = 0
    const ds = {
      getRepository(entity: unknown) {
        const repo = base.getRepository(entity as EntityTarget<ObjectLiteral>)
        if (entity !== CdrPatient) return repo
        return {
          find: repo.find.bind(repo),
          count: repo.count.bind(repo),
          createQueryBuilder() {
            const qb = repo.createQueryBuilder()
            const getMany = qb.getMany.bind(qb)
            qb.getMany = async () => {
              patientFinds += 1
              return getMany()
            }
            return qb
          },
        }
      },
    } as unknown as DataSource
    let closed = false
    const seen: number[] = []
    await expect(
      forEachCandidatePage(
        ds,
        HOME_ORG,
        null,
        async (graphs) => {
          seen.push(...graphs.map((g) => g.patient.id))
          closed = true
        },
        () => closed,
      ),
    ).rejects.toBeInstanceOf(MarketingPreviewClosedError)
    expect(patientFinds).toBe(1)
    expect(seen).toEqual(Array.from({ length: MARKETING_CANDIDATE_PAGE_SIZE }, (_, i) => i + 1))
  })

  it('loader source has no criteria / predicate vocabulary — those live in evaluateMatch', () => {
    const src = readFileSync(join(__dirname, '../loadCandidateGraphs.ts'), 'utf8')
    expect(src).not.toMatch(/\bcriteria\b/)
    expect(src).not.toMatch(/evaluateMatch/)
    expect(src).not.toMatch(/delayDays|age_min|ageMin|not_returned|appointment_types|fitSignalAny/)
    expect(loadCandidateGraphs.length).toBe(3)
  })
})
