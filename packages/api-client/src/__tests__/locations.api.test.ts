import { describe, expect, it, beforeAll, afterEach, afterAll } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { ApiClient } from '../client.js'

const baseUrl = 'http://127.0.0.1:4717'

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const loc = {
  id: 4,
  slug: 'loc-1',
  orgId: 1,
  name: 'HQ',
  type: 'physical',
  addressLine1: null,
  addressLine2: null,
  city: null,
  state: null,
  postalCode: null,
  country: 'US',
  phone: null,
  clinicType: null,
  fax: null,
  website: null,
  taxId: null,
  squareFootage: null,
  treatmentRoomCount: null,
  internalCode: null,
  timeZone: null,
  tenure: null,
  hasMortgage: null,
  occupiedSince: null,
  operatingSchedule: null,
  operationalStatus: null,
  acquiredDate: null,
  hours: [],
  openedOn: null,
  deactivatedAt: null,
  createdAt: '2020-01-01T00:00:00.000Z',
  updatedAt: '2020-01-01T00:00:00.000Z',
}

describe('locations', () => {
  it('list passes type filter', async () => {
    server.use(
      http.get(`${baseUrl}/api/locations`, ({ request }) => {
        const u = new URL(request.url)
        expect(u.searchParams.get('type')).toBe('physical')
        return HttpResponse.json([loc])
      }),
    )
    const client = new ApiClient({ baseUrl })
    const rows = await client.locations.list({ type: 'physical' })
    expect(rows[0]?.name).toBe('HQ')
  })

  it('create', async () => {
    server.use(
      http.post(`${baseUrl}/api/locations`, async ({ request }) => {
        const body = (await request.json()) as { name: string; type: string }
        expect(body.name).toBe('Branch')
        expect(body.type).toBe('physical')
        return HttpResponse.json({ ...loc, name: 'Branch' }, { status: 201 })
      }),
    )
    const client = new ApiClient({ baseUrl })
    const l = await client.locations.create({ name: 'Branch', type: 'physical' })
    expect(l.name).toBe('Branch')
  })

  it('get', async () => {
    server.use(http.get(`${baseUrl}/api/locations/loc-1`, () => HttpResponse.json(loc)))
    const client = new ApiClient({ baseUrl })
    const l = await client.locations.get('loc-1')
    expect(l.slug).toBe('loc-1')
  })

  it('update', async () => {
    server.use(
      http.patch(`${baseUrl}/api/locations/loc-1`, async ({ request }) => {
        const body = (await request.json()) as { name: string }
        expect(body.name).toBe('HQ2')
        return HttpResponse.json({ ...loc, name: 'HQ2' })
      }),
    )
    const client = new ApiClient({ baseUrl })
    const l = await client.locations.update('loc-1', { name: 'HQ2' })
    expect(l.name).toBe('HQ2')
  })

  it('remove', async () => {
    server.use(
      http.delete(`${baseUrl}/api/locations/loc-1`, () => new HttpResponse(null, { status: 204 })),
    )
    const client = new ApiClient({ baseUrl })
    await expect(client.locations.remove('loc-1')).resolves.toBeUndefined()
  })
})
