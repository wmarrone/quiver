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
  all: [{ type: 'not_returned' }, { type: 'no_future_appointment_within', months: 3 }],
  fitSignalAny: [
    { type: 'has_hearing_aid_fit' },
    { type: 'event_delay', event: 'fitting_completed', delayDays: 45 },
  ],
}

const listAWithFittingDelay: MarketingSupportListCriteria = {
  version: 1,
  all: [
    { type: 'event_delay', event: 'fitting_completed', delayDays: 45 },
    { type: 'not_returned' },
    { type: 'no_future_appointment_within', months: 3 },
  ],
  fitSignalAny: [
    { type: 'has_hearing_aid_fit' },
    { type: 'event_delay', event: 'fitting_completed', delayDays: 45 },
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
    const result = evaluateMatch(graph(), listAWithFittingDelay, T, { streamDedupe: false })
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
    const result = evaluateMatch(graph({ visits: [yesterday] }), listAWithFittingDelay, T, {
      streamDedupe: false,
    })
    expect(result.matched).toBe(false)
  })

  it('does not match a returned device (D2 interim: deactivated_at or line returned_at)', () => {
    const returned = device({ deactivatedAt: new Date('2026-09-01T00:00:00.000Z') })
    const result = evaluateMatch(graph({ devices: [returned] }), listAWithFittingDelay, T, {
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
    const result = evaluateMatch(graph({ visits: [visit(), upcoming] }), listAWithFittingDelay, T, {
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
    const result = evaluateMatch(graph({ visits: [visit(), later] }), listAWithFittingDelay, T, {
      streamDedupe: false,
    })
    expect(result.matched).toBe(true)
  })

  it('still matches when private-pay / warranty fields would be populated (dropped filters unused)', () => {
    const result = evaluateMatch(graph(), listA, T, { streamDedupe: false })
    expect(result.matched).toBe(true)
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
