import { afterEach, describe, expect, it, vi } from 'vitest'
import { listFilename } from '@quiver/types'
import { ApiClient } from '../client.js'
import { createMarketingGuestApi } from '../guest.js'

const FROZEN = new Date('2026-10-15T04:30:00.000Z')
const FALLBACK = 'support-list_2026-10-14.csv'
const SERVER_NAME = 'hearing-aid-upgrades-2025_2026-10-14.csv'
const GRANT = 'grantslugaaaaaaaaaaaaaa'

afterEach(() => {
  vi.useRealTimers()
})

describe('marketing download filenames', () => {
  it('prefers Content-Disposition and falls back to the empty-name csv', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(FROZEN)
    expect(listFilename('', FROZEN)).toBe(FALLBACK)

    const guestFetch = vi.fn(async () => {
      return new Response('col\n', {
        status: 200,
        headers: { 'Content-Disposition': `attachment; filename="${SERVER_NAME}"` },
      })
    })
    const named = await createMarketingGuestApi({
      baseUrl: 'http://127.0.0.1:4711',
      fetch: guestFetch,
    }).downloadCsv(GRANT)
    expect(guestFetch).toHaveBeenCalledWith(
      `http://127.0.0.1:4711/guest/marketing/csv?grantSlug=${GRANT}`,
      expect.objectContaining({ method: 'GET', credentials: 'include' }),
    )
    expect(named.filename).toBe(SERVER_NAME)
    expect(named.filename).not.toBe('download.csv')

    const missingGuest = await createMarketingGuestApi({
      baseUrl: 'http://127.0.0.1:4711',
      fetch: vi.fn(async () => new Response('col\n', { status: 200 })),
    }).downloadCsv(GRANT)
    expect(missingGuest.filename).toBe(FALLBACK)
    expect(missingGuest.filename).not.toBe('download.csv')

    const client = new ApiClient({
      baseUrl: 'http://127.0.0.1:4711',
      fetch: vi.fn(async () => {
        return new Response('col\n', {
          status: 200,
          headers: { 'Content-Disposition': `attachment; filename="${SERVER_NAME}"` },
        })
      }),
    })
    const staff = await client.marketingSupportLists.downloadMembershipCsv('listslugaaaaaaaaaaaaaa')
    expect(staff.filename).toBe(SERVER_NAME)
    expect(staff.filename).not.toBe('listslugaaaaaaaaaaaaaa.membership.csv')

    const bare = new ApiClient({
      baseUrl: 'http://127.0.0.1:4711',
      fetch: vi.fn(async () => new Response('col\n', { status: 200 })),
    })
    const fallback =
      await bare.marketingSupportLists.downloadMembershipCsv('listslugaaaaaaaaaaaaaa')
    expect(fallback.filename).toBe(FALLBACK)
    expect(fallback.filename).not.toBe('listslugaaaaaaaaaaaaaa.membership.csv')
    expect(fallback.filename).not.toBe('download.csv')
  })

  it('parses a start body when listName is missing', async () => {
    const fetchImpl = vi.fn(async () => {
      return new Response(JSON.stringify({ grantSlug: 'grantslugaaaaaaaaaaaaaa' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })
    const body = await createMarketingGuestApi({
      baseUrl: 'http://127.0.0.1:4711',
      fetch: fetchImpl,
    }).start('grantslugaaaaaaaaaaaaaa')
    expect(body).toEqual({ grantSlug: 'grantslugaaaaaaaaaaaaaa' })
  })

  it('sends the grant slug on the code, verify, and download calls', async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/csv')) {
        return new Response('col\n', {
          status: 200,
          headers: { 'Content-Disposition': `attachment; filename="${SERVER_NAME}"` },
        })
      }
      return new Response(JSON.stringify({ attemptId: 'attempt-1', verified: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })
    const api = createMarketingGuestApi({
      baseUrl: 'http://127.0.0.1:4711',
      fetch: fetchImpl,
    })
    await api.startEmailOtp(GRANT)
    await api.verify({ grantSlug: GRANT, attemptId: 'attempt-1', code: '123456' })
    const file = await api.downloadCsv(GRANT)
    expect(file.filename).toBe(SERVER_NAME)
    expect(fetchImpl).toHaveBeenNthCalledWith(
      1,
      'http://127.0.0.1:4711/guest/marketing/verify/email/start',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ grantSlug: GRANT }),
      }),
    )
    expect(fetchImpl).toHaveBeenNthCalledWith(
      2,
      'http://127.0.0.1:4711/guest/marketing/verify',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ grantSlug: GRANT, attemptId: 'attempt-1', code: '123456' }),
      }),
    )
    expect(fetchImpl).toHaveBeenNthCalledWith(
      3,
      `http://127.0.0.1:4711/guest/marketing/csv?grantSlug=${GRANT}`,
      expect.objectContaining({ method: 'GET', credentials: 'include' }),
    )
    const params = new URL(String(fetchImpl.mock.calls[2]?.[0])).searchParams
    expect([...params.keys()]).toEqual(['grantSlug'])
  })

  it('QVR-155-AC1 parses the runs body and rejects an extra key', async () => {
    const body = {
      runs: [
        {
          runSlug: 'r1r1r1r1r1r1r1r1r1r1r1r1',
          evaluationAt: '2026-11-03T00:00:00.000Z',
          snapshotLiveCount: 2,
          downloadedByYou: false,
        },
      ],
      earlierItems: null,
      lastDownloadedAt: null,
    }
    const fetchImpl = vi.fn(async () => {
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })
    const api = createMarketingGuestApi({ baseUrl: 'http://127.0.0.1:4711', fetch: fetchImpl })
    await expect(api.listRuns(GRANT)).resolves.toEqual(body)
    const extra = vi.fn(async () => {
      return new Response(JSON.stringify({ ...body, matchCount: 1 }), { status: 200 })
    })
    const rejected = createMarketingGuestApi({ baseUrl: 'http://127.0.0.1:4711', fetch: extra })
    await expect(rejected.listRuns(GRANT)).rejects.toThrow('Invalid response shape')
  })

  it('QVR-155-AC2 and AC3 append only the selection query keys', async () => {
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL) => {
      return new Response('patient.given_name\r\n', {
        status: 200,
        headers: { 'Content-Disposition': 'attachment; filename="list_2026-11-01.csv"' },
      })
    })
    const api = createMarketingGuestApi({ baseUrl: 'http://127.0.0.1:4711', fetch: fetchImpl })
    await api.downloadCsv(GRANT, {
      runSlugs: ['r2r2r2r2r2r2r2r2r2r2r2r2', 'r2r2r2r2r2r2r2r2r2r2r2r2'],
      earlierItems: true,
    })
    const url = String(fetchImpl.mock.calls[0]?.[0])
    expect(url).toContain('runSlug=r2r2r2r2r2r2r2r2r2r2r2r2')
    expect(url).toContain('earlierItems=1')
    expect(url.split('runSlug=').length - 1).toBe(2)
  })
})
