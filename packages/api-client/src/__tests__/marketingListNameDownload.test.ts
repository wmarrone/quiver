import { afterEach, describe, expect, it, vi } from 'vitest'
import { listFilename } from '@quiver/types'
import { ApiClient } from '../client.js'
import { createMarketingGuestApi } from '../guest.js'

const FROZEN = new Date('2026-10-15T04:30:00.000Z')
const FALLBACK = 'support-list_2026-10-14.csv'
const SERVER_NAME = 'hearing-aid-upgrades-2025_2026-10-14.csv'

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
    }).downloadCsv()
    expect(named.filename).toBe(SERVER_NAME)
    expect(named.filename).not.toBe('download.csv')

    const missingGuest = await createMarketingGuestApi({
      baseUrl: 'http://127.0.0.1:4711',
      fetch: vi.fn(async () => new Response('col\n', { status: 200 })),
    }).downloadCsv()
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
})
