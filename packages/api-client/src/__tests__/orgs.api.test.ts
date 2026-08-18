import { describe, expect, it, beforeAll, afterEach, afterAll } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { ApiClient } from '../client.js'

const baseUrl = 'http://127.0.0.1:4713'

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const sampleOrg = {
  id: 1,
  slug: 'acme',
  name: 'Acme',
  type: 1,
  isHipaaCe: false,
  deactivatedAt: null,
  createdAt: '2020-01-01T00:00:00.000Z',
  updatedAt: '2020-01-01T00:00:00.000Z',
}

describe('orgs', () => {
  it('list', async () => {
    server.use(http.get(`${baseUrl}/api/orgs`, () => HttpResponse.json([sampleOrg])))
    const client = new ApiClient({ baseUrl })
    const rows = await client.orgs.list()
    expect(rows).toHaveLength(1)
    expect(rows[0]?.slug).toBe('acme')
  })

  it('list forwards filters and X-Org-Context', async () => {
    server.use(
      http.get(`${baseUrl}/api/orgs`, ({ request }) => {
        expect(request.headers.get('X-Org-Context')).toBe('ctx-slug')
        const u = new URL(request.url)
        expect(u.searchParams.get('includeDeactivated')).toBe('true')
        expect(u.searchParams.get('type')).toBe('2')
        return HttpResponse.json([])
      }),
    )
    const client = new ApiClient({ baseUrl })
    await client.orgs.list({ includeDeactivated: true, type: 2 }, 'ctx-slug')
  })

  it('get', async () => {
    server.use(http.get(`${baseUrl}/api/orgs/acme`, () => HttpResponse.json(sampleOrg)))
    const client = new ApiClient({ baseUrl })
    const o = await client.orgs.get('acme', { includeDeactivated: true })
    expect(o.slug).toBe('acme')
  })

  it('create', async () => {
    server.use(
      http.post(`${baseUrl}/api/orgs`, async ({ request }) => {
        const body = (await request.json()) as { name: string; type: number }
        expect(body.name).toBe('NewCo')
        expect(body.type).toBe(1)
        return HttpResponse.json({ ...sampleOrg, slug: 'newco', name: 'NewCo' }, { status: 201 })
      }),
    )
    const client = new ApiClient({ baseUrl })
    const o = await client.orgs.create({ name: 'NewCo', type: 1 })
    expect(o.slug).toBe('newco')
  })

  it('createFromScenario', async () => {
    server.use(
      http.post(`${baseUrl}/api/orgs/from-scenario`, async ({ request }) => {
        const body = (await request.json()) as { scenarioId: string; org: { name: string } }
        expect(body.scenarioId).toBe('owned_clinic')
        return HttpResponse.json(
          { org: { ...sampleOrg, slug: 'clinic', name: body.org.name }, relatedOrgs: [] },
          { status: 201 },
        )
      }),
    )
    const client = new ApiClient({ baseUrl })
    const r = await client.orgs.createFromScenario({
      scenarioId: 'owned_clinic',
      org: { name: 'Clinic', type: 2 },
    })
    expect(r.org.slug).toBe('clinic')
  })

  it('update', async () => {
    server.use(
      http.patch(`${baseUrl}/api/orgs/acme`, async ({ request }) => {
        const body = (await request.json()) as { name: string }
        expect(body.name).toBe('Acme II')
        return HttpResponse.json({ ...sampleOrg, name: 'Acme II' })
      }),
    )
    const client = new ApiClient({ baseUrl })
    const o = await client.orgs.update('acme', { name: 'Acme II' })
    expect(o.name).toBe('Acme II')
  })

  it('deactivate', async () => {
    server.use(
      http.delete(`${baseUrl}/api/orgs/acme`, () => new HttpResponse(null, { status: 204 })),
    )
    const client = new ApiClient({ baseUrl })
    await expect(client.orgs.deactivate('acme')).resolves.toBeUndefined()
  })
})
