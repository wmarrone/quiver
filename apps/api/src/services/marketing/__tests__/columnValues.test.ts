import { describe, expect, it } from 'vitest'
import {
  MARKETING_SUPPORT_LIST_COLUMN_KEYS,
  MARKETING_SUPPORT_LIST_DENIED_COLUMN_KEYS,
} from '@quiver/types'
import { buildCsv } from '../columnValues.js'
import type { CandidateGraph } from '../candidateGraph.js'

const graph: CandidateGraph = {
  patient: {
    id: 1,
    slug: 'patientslugaaaaaaaaaaaa',
    givenName: 'Ada',
    familyName: 'Lovelace',
    preferredName: null,
    displayFullName: 'Ada Lovelace',
    dateOfBirth: '1980-01-15',
    email: 'ada@example.com',
    phone: '5551112222',
    city: 'London',
    state: null,
    postalCode: null,
    doNotEmail: true,
    doNotMessage: false,
    deactivatedAt: null,
  },
  visits: [
    {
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
    },
  ],
  devices: [],
  liveMembershipOnThisList: false,
}

describe('membership CSV columns (C2 / C3)', () => {
  it('emits selected columns only and never ehr_id / serial / street', () => {
    const csv = buildCsv(
      ['patient.given_name', 'patient.email', 'patient.do_not_email'],
      [{ graph, trigger: { arm: 'visit', visitId: '10', triggerKey: 'visit:10' } }],
    )
    expect(csv.startsWith('patient.given_name,patient.email,patient.do_not_email')).toBe(true)
    expect(csv).toContain('Ada')
    expect(csv).toContain('true')
    for (const denied of MARKETING_SUPPORT_LIST_DENIED_COLUMN_KEYS) {
      expect(csv).not.toContain(denied)
    }
    expect(MARKETING_SUPPORT_LIST_COLUMN_KEYS.some((k) => k.includes('ehr_id'))).toBe(false)
  })

  it('prefixes spreadsheet formula characters so a cell is not executed', () => {
    const formula = {
      ...graph,
      patient: { ...graph.patient, givenName: '=cmd|calc', email: '+1+1' },
    }
    const padded = {
      ...graph,
      patient: { ...graph.patient, givenName: ' =cmd', email: '\t+1+1' },
    }
    const csv = buildCsv(
      ['patient.given_name', 'patient.email'],
      [{ graph: formula }, { graph: padded }],
    )
    expect(csv).toContain("'=cmd|calc")
    expect(csv).toContain("'+1+1")
    expect(csv).toContain("' =cmd")
    expect(csv).toContain("'\t+1+1")
  })
})
