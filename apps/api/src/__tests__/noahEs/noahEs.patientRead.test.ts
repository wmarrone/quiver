import { describe, expect, it, vi } from 'vitest'
import { NoahEsApiClient, noahEsPatientUrl } from '../../services/noahEs/NoahEsApiClient'
import {
  patientDetailMatches,
  readNoahEsPatientList,
} from '../../services/noahEs/noahEsPatientRead'

const PATIENT = 'cccccccc-cccc-cccc-cccc-cccccccccccc'

describe('NOAH ES patient list parser', () => {
  it('reads the first patient id from an array or an items page', () => {
    expect(readNoahEsPatientList([{ patientId: PATIENT }])).toEqual({
      kind: 'patient',
      patientId: PATIENT,
    })
    expect(readNoahEsPatientList({ items: [{ Id: PATIENT.toUpperCase() }] })).toEqual({
      kind: 'patient',
      patientId: PATIENT,
    })
    expect(readNoahEsPatientList([])).toEqual({ kind: 'empty' })
    expect(readNoahEsPatientList({ items: [] })).toEqual({ kind: 'empty' })
  })

  it('rejects an unfamiliar body and a page whose rows have no id', () => {
    expect(readNoahEsPatientList({ patients: [{ patientId: PATIENT }] })).toEqual({
      kind: 'unrecognized',
    })
    expect(readNoahEsPatientList({ next: 'https://example.test/more' })).toEqual({
      kind: 'unrecognized',
    })
    expect(readNoahEsPatientList([{ name: 'Ada' }])).toEqual({ kind: 'unreadable' })
  })

  it('matches a chart only when the body is that patient', () => {
    expect(patientDetailMatches({ patientId: PATIENT }, PATIENT)).toBe(true)
    expect(patientDetailMatches({ patient: { patientId: PATIENT } }, PATIENT)).toBe(false)
    expect(
      patientDetailMatches({ patientId: 'dddddddd-dddd-dddd-dddd-dddddddddddd' }, PATIENT),
    ).toBe(false)
  })

  it('posts an empty advanced search and treats a 403 as a failed read', async () => {
    const tenantId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
    const calls: Array<{ url: string; init: RequestInit }> = []
    vi.stubGlobal('fetch', async (url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} })
      if (String(url).endsWith('/connect/token')) {
        return Response.json({ access_token: 'tok', expires_in: 3600 })
      }
      return new Response('no', { status: 403 })
    })
    try {
      const client = new NoahEsApiClient({
        secrets: {
          getJson: async () => ({ target: 'qa', clientId: 'cid', clientSecret: 'sec' }),
        } as never,
        envName: 'test',
        target: 'qa',
        tokenUrl: 'https://idp.example.test/connect/token',
        tokenHosts: ['idp.example.test'],
      })
      await expect(
        client.listPatients({ apiBaseUrl: 'https://api.example.test', tenantId }),
      ).resolves.toEqual({ kind: 'failed' })
      const search = calls.find((call) => call.url.includes('/api/Patients/advanced-search'))
      expect(search?.url).toBe(
        `https://api.example.test/${tenantId}/api/Patients/advanced-search?skip=0&take=100`,
      )
      expect(search?.init.method).toBe('POST')
      expect(search?.init.body).toBe('{}')
      const headers = search?.init.headers as Record<string, string>
      expect(headers['X-Api-Version']).toBe('1.0')
      expect(headers.authorization).toBe('Bearer tok')
      expect(headers['X-Idempotent-ID']?.length).toBeGreaterThanOrEqual(30)
      expect(calls.some((call) => call.url.includes('/api/patients'))).toBe(false)
      expect(noahEsPatientUrl('https://api.example.test', tenantId, PATIENT)).toBe(
        `https://api.example.test/${tenantId}/api/Patients/${PATIENT}`,
      )
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
