import { describe, expect, it, beforeAll, afterEach, afterAll } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { ApiClient } from '../client.js'

const baseUrl = 'http://127.0.0.1:4716'

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const user = {
  id: 3,
  slug: 'usr',
  email: 'u@example.com',
  firstName: 'U',
  lastName: 'R',
  orgId: 1,
  isAdmin: false,
  isProvider: false,
  cognitoSub: null,
  deactivatedAt: null,
  createdAt: '2020-01-01T00:00:00.000Z',
  updatedAt: '2020-01-01T00:00:00.000Z',
  locationIds: [1],
  nonclinicalScope: 'none',
  operatingUnitSlugs: [],
}

describe('users', () => {
  it('list passes query and optional X-Org-Context', async () => {
    server.use(
      http.get(`${baseUrl}/api/users`, ({ request }) => {
        expect(request.headers.get('X-Org-Context')).toBe('other')
        const u = new URL(request.url)
        expect(u.searchParams.get('isAdmin')).toBe('true')
        expect(u.searchParams.get('locationId')).toBe('5')
        return HttpResponse.json([user])
      }),
    )
    const client = new ApiClient({ baseUrl })
    const rows = await client.users.list({ isAdmin: true, locationId: 5 }, 'other')
    expect(rows).toHaveLength(1)
  })

  it('create', async () => {
    server.use(
      http.post(`${baseUrl}/api/users`, async ({ request }) => {
        const body = (await request.json()) as { email: string; isAdmin: boolean }
        expect(body.email).toBe('n@example.com')
        expect(body.isAdmin).toBe(false)
        return HttpResponse.json({ ...user, email: 'n@example.com' }, { status: 201 })
      }),
    )
    const client = new ApiClient({ baseUrl })
    const u = await client.users.create({
      email: 'n@example.com',
      isAdmin: false,
      locationIds: [],
    })
    expect(u.email).toBe('n@example.com')
  })

  it('inviteDomains', async () => {
    server.use(
      http.get(`${baseUrl}/api/users/invite-domains`, ({ request }) => {
        expect(request.headers.get('X-Org-Context')).toBe('acme')
        return HttpResponse.json({ domains: [{ domain: 'acme.example.com' }] })
      }),
    )
    const client = new ApiClient({ baseUrl })
    const res = await client.users.inviteDomains('acme')
    expect(res.domains).toEqual([{ domain: 'acme.example.com' }])
  })

  it('inviteFromEhrUser', async () => {
    server.use(
      http.post(`${baseUrl}/api/users/invite-from-ehr`, async ({ request }) => {
        expect(request.headers.get('X-Org-Context')).toBe('acme')
        const body = (await request.json()) as { ehrUserSlug: string }
        expect(body.ehrUserSlug).toBe('ehr1')
        return HttpResponse.json(
          { ...user, ehrUserSlug: 'ehr1', provisioningStatus: 'invited' },
          {
            status: 201,
          },
        )
      }),
    )
    const client = new ApiClient({ baseUrl })
    const u = await client.users.inviteFromEhrUser({ ehrUserSlug: 'ehr1' }, 'acme')
    expect(u.provisioningStatus).toBe('invited')
    expect(u.ehrUserSlug).toBe('ehr1')
  })

  it('get', async () => {
    server.use(http.get(`${baseUrl}/api/users/usr`, () => HttpResponse.json(user)))
    const client = new ApiClient({ baseUrl })
    const u = await client.users.get('usr')
    expect(u.id).toBe(3)
  })

  it('update', async () => {
    server.use(
      http.patch(`${baseUrl}/api/users/usr`, async ({ request }) => {
        const body = (await request.json()) as { email?: string }
        expect(body.email).toBe('new@example.com')
        return HttpResponse.json({ ...user, email: 'new@example.com' })
      }),
    )
    const client = new ApiClient({ baseUrl })
    const u = await client.users.update('usr', { email: 'new@example.com' })
    expect(u.email).toBe('new@example.com')
  })

  it('setHomeOrg', async () => {
    server.use(
      http.put(`${baseUrl}/api/users/usr/home-org`, async ({ request }) => {
        const body = (await request.json()) as { orgSlug: string }
        expect(body.orgSlug).toBe('acme')
        return HttpResponse.json({ ...user, orgId: 8 })
      }),
    )
    const client = new ApiClient({ baseUrl })
    const u = await client.users.setHomeOrg('usr', { orgSlug: 'acme' })
    expect(u.orgId).toBe(8)
  })

  it('remove', async () => {
    server.use(
      http.delete(`${baseUrl}/api/users/usr`, () => new HttpResponse(null, { status: 204 })),
    )
    const client = new ApiClient({ baseUrl })
    await expect(client.users.remove('usr')).resolves.toBeUndefined()
  })
})
