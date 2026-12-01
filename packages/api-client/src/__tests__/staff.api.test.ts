import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { ApiClient } from '../client.js'

const baseUrl = 'http://127.0.0.1:4718'
const server = setupServer()

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const sampleLicense = {
  slug: 'lic1',
  userSlug: 'prov1',
  state: 'TX',
  licenseType: 'audiologist',
  licenseTypeUnknown: null,
  licenseNumber: 'TX-1234',
  issuingAuthority: 'TDLR',
  issuedOn: '2024-01-01',
  expiresOn: '2026-12-31',
  renewsOn: null,
  status: 'active',
  notes: null,
  dueDate: '2026-12-31',
  daysUntil: 30,
  severity: 'warning',
  deactivatedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

describe('staff API client (QVR-152-CLIENT-01)', () => {
  it('calls all 8 staff endpoints with expected paths, methods, query params, and X-Org-Context', async () => {
    const client = new ApiClient({ baseUrl })

    // 1. list
    server.use(
      http.get(`${baseUrl}/api/staff`, ({ request }) => {
        const u = new URL(request.url)
        expect(u.searchParams.get('practiceSlug')).toBe('prac1')
        expect(u.searchParams.get('locationSlug')).toBe('loc1')
        expect(u.searchParams.get('q')).toBe('Jane')
        expect(request.headers.get('X-Org-Context')).toBe('org1')
        return HttpResponse.json({
          items: [],
          filterOptions: { practices: [], locations: [] },
        })
      }),
    )
    const listed = await client.staff.list(
      { practiceSlug: 'prac1', locationSlug: 'loc1', q: 'Jane' },
      'org1',
    )
    expect(listed.items).toEqual([])

    // 2. listRenewals
    server.use(
      http.get(`${baseUrl}/api/staff/licenses`, ({ request }) => {
        const u = new URL(request.url)
        expect(u.searchParams.get('state')).toBe('TX')
        expect(u.searchParams.get('windowDays')).toBe('30')
        expect(request.headers.get('X-Org-Context')).toBe('org1')
        return HttpResponse.json({
          items: [],
          summary: {
            expiredOrOverdue: 0,
            dueWithin14Days: 0,
            dueWithin30Days: 0,
            dueWithin90Days: 0,
          },
          filterOptions: { practices: [], locations: [], states: ['TX'] },
        })
      }),
    )
    const renewals = await client.staff.listRenewals({ state: 'TX', windowDays: '30' }, 'org1')
    expect(renewals.filterOptions.states).toEqual(['TX'])

    // 3. getProvider
    server.use(
      http.get(`${baseUrl}/api/staff/prov1`, ({ request }) => {
        const u = new URL(request.url)
        expect(u.searchParams.get('includeDeactivated')).toBe('true')
        expect(request.headers.get('X-Org-Context')).toBe('org1')
        return HttpResponse.json({
          userSlug: 'prov1',
          firstName: 'Jane',
          lastName: 'Doe',
          practices: [],
          locations: [],
          npiNumber: '1234567893',
          licenses: [sampleLicense],
        })
      }),
    )
    const detail = await client.staff.getProvider('prov1', { includeDeactivated: true }, 'org1')
    expect(detail.npiNumber).toBe('1234567893')

    // 4. updateProfile
    server.use(
      http.patch(`${baseUrl}/api/staff/prov1/profile`, async ({ request }) => {
        expect(request.headers.get('X-Org-Context')).toBe('org1')
        expect(await request.json()).toEqual({ npiNumber: '1234567893' })
        return HttpResponse.json({
          userSlug: 'prov1',
          npiNumber: '1234567893',
          duplicateNpiWarning: false,
          updatedAt: '2026-01-01T00:00:00.000Z',
        })
      }),
    )
    const prof = await client.staff.updateProfile('prov1', { npiNumber: '1234567893' }, 'org1')
    expect(prof.duplicateNpiWarning).toBe(false)

    // 5. listProviderLicenses
    server.use(
      http.get(`${baseUrl}/api/staff/prov1/licenses`, ({ request }) => {
        const u = new URL(request.url)
        expect(u.searchParams.get('includeDeactivated')).toBe('false')
        return HttpResponse.json([sampleLicense])
      }),
    )
    const provLics = await client.staff.listProviderLicenses(
      'prov1',
      { includeDeactivated: false },
      'org1',
    )
    expect(provLics).toHaveLength(1)

    // 6. createLicense
    server.use(
      http.post(`${baseUrl}/api/staff/prov1/licenses`, async ({ request }) => {
        expect(request.headers.get('X-Org-Context')).toBe('org1')
        expect(await request.json()).toEqual({
          state: 'TX',
          licenseType: 'audiologist',
          licenseNumber: 'TX-1234',
        })
        return HttpResponse.json(sampleLicense, { status: 201 })
      }),
    )
    const created = await client.staff.createLicense(
      'prov1',
      { state: 'TX', licenseType: 'audiologist', licenseNumber: 'TX-1234' },
      'org1',
    )
    expect(created.slug).toBe('lic1')

    // 7. updateLicense
    server.use(
      http.patch(`${baseUrl}/api/staff/prov1/licenses/lic1`, async ({ request }) => {
        expect(request.headers.get('X-Org-Context')).toBe('org1')
        expect(await request.json()).toEqual({ notes: 'Renewed' })
        return HttpResponse.json({ ...sampleLicense, notes: 'Renewed' })
      }),
    )
    const updated = await client.staff.updateLicense('prov1', 'lic1', { notes: 'Renewed' }, 'org1')
    expect(updated.notes).toBe('Renewed')

    // 8. deactivateLicense
    server.use(
      http.delete(`${baseUrl}/api/staff/prov1/licenses/lic1`, ({ request }) => {
        expect(request.headers.get('X-Org-Context')).toBe('org1')
        return new HttpResponse(null, { status: 204 })
      }),
    )
    await client.staff.deactivateLicense('prov1', 'lic1', 'org1')
  })
})
