import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { MarketingSupportListCriteria } from '@quiver/types'
import {
  CriteriaNotImplementedError,
  type CandidateDevice,
  type CandidateGraph,
  type CandidatePatient,
  type CandidateVisit,
} from '../candidateGraph.js'
import { evaluateMatch } from '../evaluateMatch.js'

const T = new Date('2026-09-18T12:00:00.000Z')

function patient(overrides: Partial<CandidatePatient> = {}): CandidatePatient {
  return {
    id: 1,
    slug: 'patientslugaaaaaaaaaaaa',
    givenName: 'Ada',
    familyName: 'Lovelace',
    preferredName: null,
    displayFullName: 'Ada Lovelace',
    dateOfBirth: '1980-01-15',
    email: 'ada@example.com',
    phone: '5551112222',
    city: null,
    state: null,
    postalCode: null,
    doNotEmail: false,
    doNotMessage: false,
    deactivatedAt: null,
    ...overrides,
  }
}

function visit(overrides: Partial<CandidateVisit> = {}): CandidateVisit {
  return {
    id: '10',
    slug: 'visitslugaaaaaaaaaaaaaa',
    status: 'completed',
    scheduledAt: new Date('2026-08-04T15:00:00.000Z'),
    endedAt: new Date('2026-08-04T16:00:00.000Z'),
    visitAnchorAt: new Date('2026-08-04T15:00:00.000Z'),
    quiverAppointmentTypeKey: 'fitting',
    typeName: 'Fitting',
    locationName: 'Main',
    providerName: 'Dr Fit',
    deactivatedAt: null,
    ...overrides,
  }
}

function device(overrides: Partial<CandidateDevice> = {}): CandidateDevice {
  return {
    id: 20,
    slug: 'deviceslugaaaaaaaaaaaaa',
    typeCode: 'HAID',
    observedAt: new Date('2026-08-04T16:00:00.000Z'),
    isInUse: true,
    deactivatedAt: null,
    discardedAt: null,
    lineReturnedAt: null,
    lineDeliveredAt: new Date('2026-08-04T16:00:00.000Z'),
    ...overrides,
  }
}

function graph(overrides: Partial<CandidateGraph> = {}): CandidateGraph {
  return {
    patient: patient(),
    visits: [visit()],
    devices: [device()],
    liveMembershipOnThisList: false,
    ...overrides,
  }
}

const listA: MarketingSupportListCriteria = {
  version: 1,
  all: [
    { type: 'event_delay', event: 'fitting_completed', delayDays: 45 },
    { type: 'not_returned' },
    { type: 'no_future_appointment_within', months: 3 },
  ],
}

const listB: MarketingSupportListCriteria = {
  version: 1,
  all: [
    { type: 'appointment_status', status: 'completed' },
    { type: 'event_delay', event: 'appointment_completed', delayDays: 5 },
    { type: 'appointment_types', mode: 'all', quiverKeys: [] },
    { type: 'age_min', years: 18 },
  ],
}

describe('evaluateMatch List A (45-day post-fit)', () => {
  it('matches a fitting completed 45 days ago, HA not returned, no upcoming visit; trigger is the visit', () => {
    const result = evaluateMatch(graph(), listA, T, { streamDedupe: false })
    expect(result.matched).toBe(true)
    expect(result.trigger).toEqual({
      arm: 'visit',
      visitId: '10',
      triggerKey: 'visit:10',
    })
  })

  it('does not match a fitting yesterday (delay)', () => {
    const yesterday = visit({
      scheduledAt: new Date('2026-09-17T15:00:00.000Z'),
      endedAt: new Date('2026-09-17T16:00:00.000Z'),
      visitAnchorAt: new Date('2026-09-17T15:00:00.000Z'),
    })
    const result = evaluateMatch(graph({ visits: [yesterday] }), listA, T, {
      streamDedupe: false,
    })
    expect(result.matched).toBe(false)
  })

  it('does not match a returned device (D2 interim: deactivated_at or line returned_at)', () => {
    const returned = device({ deactivatedAt: new Date('2026-09-01T00:00:00.000Z') })
    const result = evaluateMatch(graph({ devices: [returned] }), listA, T, {
      streamDedupe: false,
    })
    expect(result.matched).toBe(false)
  })

  it('does not match an accessory; only a hearing-aid device counts', () => {
    const accessory = device({ typeCode: 'ACC' })
    const result = evaluateMatch(graph({ devices: [accessory] }), listA, T, {
      streamDedupe: false,
    })
    expect(result.matched).toBe(false)
  })

  it('does not match when a visit is scheduled within 2 months', () => {
    const upcoming = visit({
      id: '11',
      slug: 'upcomingvisaaaaaaaaaaaa',
      status: 'confirmed',
      scheduledAt: new Date('2026-11-01T15:00:00.000Z'),
      endedAt: null,
      visitAnchorAt: new Date('2026-11-01T15:00:00.000Z'),
      quiverAppointmentTypeKey: 'testing',
      typeName: 'Testing',
    })
    const result = evaluateMatch(graph({ visits: [visit(), upcoming] }), listA, T, {
      streamDedupe: false,
    })
    expect(result.matched).toBe(false)
  })

  it('matches when the next visit is 4 months out', () => {
    const later = visit({
      id: '12',
      slug: 'latervisitaaaaaaaaaaaaa',
      status: 'confirmed',
      scheduledAt: new Date('2027-01-20T15:00:00.000Z'),
      endedAt: null,
      visitAnchorAt: new Date('2027-01-20T15:00:00.000Z'),
      quiverAppointmentTypeKey: 'testing',
      typeName: 'Testing',
    })
    const result = evaluateMatch(graph({ visits: [visit(), later] }), listA, T, {
      streamDedupe: false,
    })
    expect(result.matched).toBe(true)
  })

  it('does not match a hearing-aid fit that has no fitting visit', () => {
    const result = evaluateMatch(
      graph({
        visits: [],
        devices: [device()],
      }),
      listA,
      T,
      { streamDedupe: false },
    )
    expect(result.matched).toBe(false)
  })

  it('matches Test and Fit the same way as Fitting', () => {
    const result = evaluateMatch(
      graph({
        visits: [visit({ quiverAppointmentTypeKey: 'test_and_fit', typeName: 'Test and Fit' })],
      }),
      listA,
      T,
      { streamDedupe: false },
    )
    expect(result.matched).toBe(true)
    expect(result.trigger?.arm).toBe('visit')
  })
})

describe('evaluateMatch List B (completed appointment review)', () => {
  it('matches a completed consult 5+ days ago for age 18+', () => {
    const consult = visit({
      quiverAppointmentTypeKey: 'testing',
      typeName: 'Consult',
      scheduledAt: new Date('2026-09-10T15:00:00.000Z'),
      endedAt: new Date('2026-09-10T16:00:00.000Z'),
      visitAnchorAt: new Date('2026-09-10T15:00:00.000Z'),
    })
    const result = evaluateMatch(graph({ visits: [consult], devices: [] }), listB, T, {
      streamDedupe: true,
    })
    expect(result.matched).toBe(true)
    expect(result.trigger?.arm).toBe('visit')
  })

  it('does not match age 17', () => {
    const consult = visit({
      quiverAppointmentTypeKey: 'testing',
      scheduledAt: new Date('2026-09-10T15:00:00.000Z'),
      endedAt: new Date('2026-09-10T16:00:00.000Z'),
      visitAnchorAt: new Date('2026-09-10T15:00:00.000Z'),
    })
    const result = evaluateMatch(
      graph({
        patient: patient({ dateOfBirth: '2009-09-19' }),
        visits: [consult],
        devices: [],
      }),
      listB,
      T,
      { streamDedupe: true },
    )
    expect(result.matched).toBe(false)
  })

  it('triggers the visit that waited 5 days, not a newer completed visit', () => {
    const waited = visit({
      id: '10',
      slug: 'waitedvisitaaaaaaaaaaa',
      quiverAppointmentTypeKey: 'testing',
      typeName: 'Consult',
      scheduledAt: new Date('2026-09-01T15:00:00.000Z'),
      endedAt: new Date('2026-09-01T16:00:00.000Z'),
      visitAnchorAt: new Date('2026-09-01T15:00:00.000Z'),
    })
    const recent = visit({
      id: '11',
      slug: 'recentvisitaaaaaaaaaaa',
      quiverAppointmentTypeKey: 'fitting',
      typeName: 'Fitting',
      scheduledAt: new Date('2026-09-16T15:00:00.000Z'),
      endedAt: new Date('2026-09-16T16:00:00.000Z'),
      visitAnchorAt: new Date('2026-09-16T15:00:00.000Z'),
    })
    const result = evaluateMatch(graph({ visits: [waited, recent], devices: [] }), listB, T, {
      streamDedupe: false,
    })
    expect(result.matched).toBe(true)
    expect(result.trigger).toEqual({
      arm: 'visit',
      visitId: '10',
      triggerKey: 'visit:10',
    })
  })

  it('stream-dedupes a second completed visit when a live membership exists', () => {
    const consult = visit({
      quiverAppointmentTypeKey: 'other',
      scheduledAt: new Date('2026-09-10T15:00:00.000Z'),
      endedAt: new Date('2026-09-10T16:00:00.000Z'),
      visitAnchorAt: new Date('2026-09-10T15:00:00.000Z'),
    })
    const result = evaluateMatch(
      graph({ visits: [consult], devices: [], liveMembershipOnThisList: true }),
      listB,
      T,
      { streamDedupe: true },
    )
    expect(result.matched).toBe(false)
  })
})

function endedDaysBefore(days: number): Date {
  const start = Date.UTC(T.getUTCFullYear(), T.getUTCMonth(), T.getUTCDate())
  return new Date(start - days * 24 * 60 * 60 * 1000)
}

function fittingEndedDaysBefore(
  days: number,
  overrides: Partial<CandidateVisit> = {},
): CandidateVisit {
  const at = endedDaysBefore(days)
  return visit({
    scheduledAt: at,
    endedAt: at,
    visitAnchorAt: at,
    ...overrides,
  })
}

describe('evaluateMatch event delay ceiling', () => {
  const windowed: MarketingSupportListCriteria = {
    version: 1,
    all: [{ type: 'event_delay', event: 'fitting_completed', delayDays: 45, maxDelayDays: 120 }],
  }

  it('matches a fitting inside 45 to 120 days', () => {
    const result = evaluateMatch(graph({ visits: [fittingEndedDaysBefore(45)] }), windowed, T, {
      streamDedupe: false,
    })
    expect(result.matched).toBe(true)
    expect(result.trigger?.triggerKey).toBe('visit:10')
  })

  it('does not match a fitting about 200 days ago when the ceiling is 120', () => {
    const result = evaluateMatch(graph({ visits: [fittingEndedDaysBefore(200)] }), windowed, T, {
      streamDedupe: false,
    })
    expect(result.matched).toBe(false)
  })

  it('includes the 120th day and excludes the 121st', () => {
    expect(
      evaluateMatch(graph({ visits: [fittingEndedDaysBefore(120)] }), windowed, T, {
        streamDedupe: false,
      }).matched,
    ).toBe(true)
    expect(
      evaluateMatch(graph({ visits: [fittingEndedDaysBefore(121)] }), windowed, T, {
        streamDedupe: false,
      }).matched,
    ).toBe(false)
  })

  it('does not match a fitting newer than the minimum', () => {
    const result = evaluateMatch(graph({ visits: [fittingEndedDaysBefore(10)] }), windowed, T, {
      streamDedupe: false,
    })
    expect(result.matched).toBe(false)
  })

  it('still matches an old fitting when the ceiling is omitted', () => {
    const open: MarketingSupportListCriteria = {
      version: 1,
      all: [{ type: 'event_delay', event: 'fitting_completed', delayDays: 45 }],
    }
    const result = evaluateMatch(graph({ visits: [fittingEndedDaysBefore(200)] }), open, T, {
      streamDedupe: false,
    })
    expect(result.matched).toBe(true)
  })

  it('keeps an in-window fitting when an older fitting is outside the window', () => {
    const oldFit = fittingEndedDaysBefore(200, {
      id: '9',
      slug: 'oldfittingslugaaaaaaaa',
    })
    const inWindow = fittingEndedDaysBefore(60, {
      id: '10',
      slug: 'newfittingslugaaaaaaaa',
    })
    const result = evaluateMatch(graph({ visits: [oldFit, inWindow] }), windowed, T, {
      streamDedupe: false,
    })
    expect(result.matched).toBe(true)
    expect(result.trigger).toEqual({
      arm: 'visit',
      visitId: '10',
      triggerKey: 'visit:10',
    })
  })

  it('drops a hearing-aid device older than the ceiling', () => {
    const capped: MarketingSupportListCriteria = {
      version: 1,
      all: [{ type: 'event_delay', event: 'ha_fit', delayDays: 45, maxDelayDays: 120 }],
    }
    const oldDevice = device({
      observedAt: endedDaysBefore(200),
      lineDeliveredAt: endedDaysBefore(200),
    })
    expect(
      evaluateMatch(graph({ visits: [], devices: [oldDevice] }), capped, T, { streamDedupe: false })
        .matched,
    ).toBe(false)

    const inWindow = device({
      observedAt: endedDaysBefore(60),
      lineDeliveredAt: endedDaysBefore(60),
    })
    const result = evaluateMatch(graph({ visits: [], devices: [inWindow] }), capped, T, {
      streamDedupe: false,
    })
    expect(result.matched).toBe(true)
    expect(result.trigger).toEqual({
      arm: 'device',
      deviceId: 20,
      triggerKey: 'device:20',
    })
  })

  it('uses the delivery date when a device also has an observed date', () => {
    const capped: MarketingSupportListCriteria = {
      version: 1,
      all: [{ type: 'event_delay', event: 'ha_fit', delayDays: 45, maxDelayDays: 120 }],
    }
    const deliveredInWindow = device({
      observedAt: endedDaysBefore(200),
      lineDeliveredAt: endedDaysBefore(60),
    })
    expect(
      evaluateMatch(graph({ visits: [], devices: [deliveredInWindow] }), capped, T, {
        streamDedupe: false,
      }).matched,
    ).toBe(true)

    const deliveredOutside = device({
      observedAt: endedDaysBefore(60),
      lineDeliveredAt: endedDaysBefore(200),
    })
    expect(
      evaluateMatch(graph({ visits: [], devices: [deliveredOutside] }), capped, T, {
        streamDedupe: false,
      }).matched,
    ).toBe(false)
  })
})

describe('evaluateMatch exclude email domains', () => {
  const fitting: MarketingSupportListCriteria = {
    version: 1,
    all: [{ type: 'event_delay', event: 'fitting_completed', delayDays: 45 }],
  }

  function withExclusion(
    domains: string[],
    excludeMissingEmail: boolean,
  ): MarketingSupportListCriteria {
    return {
      version: 1,
      all: [...fitting.all, { type: 'exclude_email_domains', domains, excludeMissingEmail }],
    }
  }

  it('drops an exact host and keeps a subdomain and another host', () => {
    expect(
      evaluateMatch(graph(), withExclusion(['example.com'], false), T, { streamDedupe: false })
        .matched,
    ).toBe(false)
    expect(
      evaluateMatch(
        graph({ patient: patient({ email: 'Ada@Example.com' }) }),
        withExclusion(['example.com'], false),
        T,
        { streamDedupe: false },
      ).matched,
    ).toBe(false)
    expect(
      evaluateMatch(
        graph({ patient: patient({ email: 'person@mail.example.com' }) }),
        withExclusion(['example.com'], false),
        T,
        { streamDedupe: false },
      ).matched,
    ).toBe(true)
    expect(
      evaluateMatch(
        graph({ patient: patient({ email: 'other@clinic.test' }) }),
        withExclusion(['example.com'], false),
        T,
        { streamDedupe: false },
      ).matched,
    ).toBe(true)
  })

  it('drops hosts under a wildcard and keeps the apex', () => {
    const criteria = withExclusion(['*.example.com'], false)
    expect(
      evaluateMatch(
        graph({ patient: patient({ email: 'person@mail.example.com' }) }),
        criteria,
        T,
        { streamDedupe: false },
      ).matched,
    ).toBe(false)
    expect(
      evaluateMatch(graph({ patient: patient({ email: 'person@a.b.example.com' }) }), criteria, T, {
        streamDedupe: false,
      }).matched,
    ).toBe(false)
    expect(
      evaluateMatch(graph({ patient: patient({ email: 'ada@example.com' }) }), criteria, T, {
        streamDedupe: false,
      }).matched,
    ).toBe(true)
  })

  it('keeps a blank email until the checkbox is on', () => {
    const blank = graph({ patient: patient({ email: null }) })
    expect(
      evaluateMatch(blank, withExclusion(['example.com'], false), T, { streamDedupe: false })
        .matched,
    ).toBe(true)
    expect(evaluateMatch(blank, withExclusion([], true), T, { streamDedupe: false }).matched).toBe(
      false,
    )
    expect(
      evaluateMatch(graph({ patient: patient({ email: '   ' }) }), withExclusion([], true), T, {
        streamDedupe: false,
      }).matched,
    ).toBe(false)
    expect(
      evaluateMatch(
        graph({ patient: patient({ email: 'not-an-email' }) }),
        withExclusion([], true),
        T,
        { streamDedupe: false },
      ).matched,
    ).toBe(true)
    expect(evaluateMatch(blank, fitting, T, { streamDedupe: false }).matched).toBe(true)
  })

  it('matches nobody when the domain rule is the only rule', () => {
    const only: MarketingSupportListCriteria = {
      version: 1,
      all: [{ type: 'exclude_email_domains', domains: ['other.test'], excludeMissingEmail: false }],
    }
    expect(
      evaluateMatch(graph({ patient: patient({ email: 'other@clinic.test' }) }), only, T, {
        streamDedupe: false,
      }).matched,
    ).toBe(false)
  })
})

describe('evaluateMatch exhaustive switch and D2 loud-fail (B3)', () => {
  it('throws not_implemented when haf_completed is selected', () => {
    const criteria: MarketingSupportListCriteria = {
      version: 1,
      all: [{ type: 'event_delay', event: 'haf_completed', delayDays: 45 }],
    }
    expect(() => evaluateMatch(graph(), criteria, T, { streamDedupe: false })).toThrow(
      CriteriaNotImplementedError,
    )
  })

  it('does not import TypeORM or a DataSource (slice-1 seam)', () => {
    const src = readFileSync(join(__dirname, '../evaluateMatch.ts'), 'utf8')
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    expect(code).not.toMatch(/from ['"]typeorm['"]/)
    expect(code).not.toMatch(/\bDataSource\b/)
    expect(code).not.toMatch(/\bgetRepository\b/)
  })
})
