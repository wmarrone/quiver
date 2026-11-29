import { describe, expect, it, beforeAll, afterEach, afterAll } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { ApiClient } from '../client.js'

const baseUrl = 'http://127.0.0.1:4714'

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const rel = {
  id: 10,
  slug: 'r1',
  sourceOrgId: 1,
  targetOrgId: 2,
  sourceOrgSlug: 'src-org',
  targetOrgSlug: 'tgt-org',
  context: 0,
  isHipaaBa: false,
  metadata: null,
  deactivatedAt: null,
  createdAt: '2020-01-01T00:00:00.000Z',
  updatedAt: '2020-01-01T00:00:00.000Z',
}

describe('orgRelationships', () => {
  it('list maps includeDeactivated when true', async () => {
    server.use(
      http.get(`${baseUrl}/api/org-relationships`, ({ request }) => {
        const u = new URL(request.url)
        expect(u.searchParams.get('includeDeactivated')).toBe('true')
        return HttpResponse.json([])
      }),
    )
    const client = new ApiClient({ baseUrl })
    await client.orgRelationships.list({ includeDeactivated: true })
  })

  it('list maps query keys sourceOrgSlug, targetOrgSlug, context', async () => {
    server.use(
      http.get(`${baseUrl}/api/org-relationships`, ({ request }) => {
        const u = new URL(request.url)
        expect(u.searchParams.get('sourceOrgSlug')).toBe('src-org')
        expect(u.searchParams.get('targetOrgSlug')).toBe('tgt-org')
        expect(u.searchParams.get('context')).toBe('2')
        return HttpResponse.json([rel])
      }),
    )
    const client = new ApiClient({ baseUrl })
    const rows = await client.orgRelationships.list({
      sourceOrgSlug: 'src-org',
      targetOrgSlug: 'tgt-org',
      context: 2,
    })
    expect(rows).toHaveLength(1)
  })

  it('create', async () => {
    server.use(
      http.post(`${baseUrl}/api/org-relationships`, async ({ request }) => {
        const body = (await request.json()) as { sourceOrgSlug: string; targetOrgSlug: string }
        expect(body.sourceOrgSlug).toBe('src-org')
        expect(body.targetOrgSlug).toBe('tgt-org')
        return HttpResponse.json(rel, { status: 201 })
      }),
    )
    const client = new ApiClient({ baseUrl })
    const r = await client.orgRelationships.create({
      sourceOrgSlug: 'src-org',
      targetOrgSlug: 'tgt-org',
      context: 0,
    })
    expect(r.id).toBe(10)
  })

  it('remove', async () => {
    server.use(
      http.delete(
        `${baseUrl}/api/org-relationships/r1`,
        () => new HttpResponse(null, { status: 204 }),
      ),
    )
    const client = new ApiClient({ baseUrl })
    await expect(client.orgRelationships.remove('r1')).resolves.toBeUndefined()
  })

  it('orgs.listRelationships hits /api/orgs/:slug/relationships', async () => {
    server.use(http.get(`${baseUrl}/api/orgs/acme/relationships`, () => HttpResponse.json([rel])))
    const client = new ApiClient({ baseUrl })
    const rows = await client.orgs.listRelationships('acme')
    expect(rows).toHaveLength(1)
    expect(rows[0]!.slug).toBe('r1')
  })

  it('orgs.listRelationships sends includeDeactivated when requested', async () => {
    server.use(
      http.get(`${baseUrl}/api/orgs/acme/relationships`, ({ request }) => {
        const u = new URL(request.url)
        expect(u.searchParams.get('includeDeactivated')).toBe('true')
        return HttpResponse.json([rel])
      }),
    )
    const client = new ApiClient({ baseUrl })
    await client.orgs.listRelationships('acme', { includeDeactivated: true })
  })

  it('get passes includeDeactivated in query when set', async () => {
    server.use(
      http.get(`${baseUrl}/api/org-relationships/r1`, ({ request }) => {
        const u = new URL(request.url)
        expect(u.searchParams.get('includeDeactivated')).toBe('true')
        return HttpResponse.json(rel)
      }),
    )
    const client = new ApiClient({ baseUrl })
    await client.orgRelationships.get('r1', { includeDeactivated: true })
  })

  it('get and patch by slug', async () => {
    server.use(
      http.get(`${baseUrl}/api/org-relationships/r1`, () => HttpResponse.json(rel)),
      http.patch(`${baseUrl}/api/org-relationships/r1`, async ({ request }) => {
        const body = (await request.json()) as { isHipaaBa: boolean }
        expect(body.isHipaaBa).toBe(true)
        return HttpResponse.json({ ...rel, isHipaaBa: true })
      }),
    )
    const client = new ApiClient({ baseUrl })
    const g = await client.orgRelationships.get('r1')
    expect(g.slug).toBe('r1')
    const p = await client.orgRelationships.patch('r1', { isHipaaBa: true })
    expect(p.isHipaaBa).toBe(true)
  })

  it('sends X-Org-Context when provided', async () => {
    server.use(
      http.get(`${baseUrl}/api/org-relationships`, ({ request }) => {
        expect(request.headers.get('X-Org-Context')).toBe('platform')
        return HttpResponse.json([])
      }),
    )
    const client = new ApiClient({ baseUrl })
    await client.orgRelationships.list(undefined, 'platform')
  })
})
