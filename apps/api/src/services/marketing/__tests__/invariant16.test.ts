import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { MarketingSupportListCriteria } from '@quiver/types'
import { evaluateMatch } from '../evaluateMatch.js'
import type { CandidateGraph } from '../candidateGraph.js'

const T = new Date('2026-09-18T12:00:00.000Z')
const criteria: MarketingSupportListCriteria = {
  version: 1,
  all: [
    { type: 'appointment_status', status: 'completed' },
    { type: 'event_delay', event: 'appointment_completed', delayDays: 5 },
    { type: 'age_min', years: 18 },
  ],
}

function graph(): CandidateGraph {
  return {
    patient: {
      id: 1,
      slug: 'patientslugaaaaaaaaaaaa',
      givenName: 'Ada',
      familyName: 'Lovelace',
      preferredName: null,
      displayFullName: 'Ada Lovelace',
      dateOfBirth: '1980-01-15',
      email: null,
      phone: null,
      city: null,
      state: null,
      postalCode: null,
      doNotEmail: false,
      doNotMessage: false,
      deactivatedAt: null,
    },
    visits: [
      {
        id: '10',
        slug: 'visitslugaaaaaaaaaaaaaa',
        status: 'completed',
        scheduledAt: new Date('2026-09-10T15:00:00.000Z'),
        endedAt: new Date('2026-09-10T16:00:00.000Z'),
        visitAnchorAt: new Date('2026-09-10T15:00:00.000Z'),
        quiverAppointmentTypeKey: 'testing',
        typeName: 'Consult',
        locationName: null,
        providerName: null,
        deactivatedAt: null,
      },
    ],
    devices: [],
    liveMembershipOnThisList: false,
  }
}

describe('invariant 16 — one matcher for preview and run', () => {
  it('preview and run service paths both call evaluateMatch', () => {
    const src = readFileSync(join(__dirname, '../marketingSupportListService.ts'), 'utf8')
    expect(src).toContain('evaluateMatch(graph, criteria, evaluationAt')
    expect(src).toMatch(/async function evaluateList/)
    expect(src).toMatch(/preview\(/)
    expect(src).toMatch(/async run\(/)
    const previewIdx = src.indexOf('async preview')
    const runIdx = src.indexOf('async run(')
    const evaluateListIdx = src.indexOf('evaluateList(')
    expect(evaluateListIdx).toBeGreaterThan(-1)
    expect(src.slice(previewIdx).includes('evaluateList')).toBe(true)
    expect(src.slice(runIdx).includes('evaluateList')).toBe(true)
  })

  it('same graph + criteria + clock yields the same match set', () => {
    const a = evaluateMatch(graph(), criteria, T, { streamDedupe: false })
    const b = evaluateMatch(graph(), criteria, T, { streamDedupe: false })
    expect(a).toEqual(b)
    expect(a.matched).toBe(true)
    expect(a.trigger?.triggerKey).toBe('visit:10')
  })
})
