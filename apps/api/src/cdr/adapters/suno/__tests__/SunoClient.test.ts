import { describe, expect, it, vi } from 'vitest'
import { SunoClient } from '../SunoClient'

describe('SunoClient', () => {
  it('verifyCredentials returns practice from first patient', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        results: [{ id: 1, practice: { id: 42, name: 'Test Practice' } }],
      }),
    })
    const client = new SunoClient({
      baseUrl: 'https://example.test',
      token: 'x'.repeat(20),
      fetchImpl,
    })
    const result = await client.verifyCredentials()
    expect(result.practice.id).toBe('42')
    expect(result.practice.name).toBe('Test Practice')
  })

  it('listUsers requests /v1/staff/', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ results: [], next: null }),
    })
    const client = new SunoClient({
      baseUrl: 'https://example.test',
      token: 'x'.repeat(20),
      fetchImpl,
    })
    for await (const _ of client.listUsers()) {
      break
    }
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://example.test/v1/staff/?limit=100',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('follows Suno next links with limit and offset', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          count: 19,
          next: 'http://prod.suno.tech/v1/staff/?limit=5&offset=5',
          results: [{ id: 1 }],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          count: 19,
          next: null,
          results: [{ id: 2 }],
        }),
      })
    const client = new SunoClient({
      baseUrl: 'https://prod.suno.tech',
      token: 'x'.repeat(20),
      fetchImpl,
    })
    const ids: number[] = []
    for await (const row of client.listUsers({ pageSize: 5 })) {
      ids.push((row as { id: number }).id)
    }
    expect(ids).toEqual([1, 2])
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('https://prod.suno.tech/v1/staff/?limit=5')
    expect(fetchImpl.mock.calls[1]?.[0]).toBe('https://prod.suno.tech/v1/staff/?limit=5&offset=5')
  })

  it('retries on 429 using Retry-After then succeeds', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: { get: (name: string) => (name.toLowerCase() === 'retry-after' ? '0' : null) },
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ results: [{ id: 1 }], next: null }),
      })
    const client = new SunoClient({
      baseUrl: 'https://example.test',
      token: 'x'.repeat(20),
      fetchImpl,
      pageDelayMs: 0,
      maxRateLimitRetries: 2,
    })
    const ids: number[] = []
    for await (const row of client.listPatients({ pageSize: 1 })) {
      ids.push((row as { id: number }).id)
    }
    expect(ids).toEqual([1])
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('listAppointments threads updated_at__gte and ordering when updatedSince is set', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ results: [], next: null }),
    })
    const client = new SunoClient({
      baseUrl: 'https://example.test',
      token: 'x'.repeat(20),
      fetchImpl,
    })
    const updatedSince = new Date('2026-03-01T00:00:00.000Z')
    for await (const _ of client.listAppointments({ updatedSince })) {
      break
    }
    const url = fetchImpl.mock.calls[0]?.[0] as string
    expect(url).toContain('updated_at__gte=2026-03-01T00%3A00%3A00.000Z')
    expect(url).toContain('ordering=updated_at')
  })

  it('listPatients threads updated_at__gte and ordering when updatedSince is set', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ results: [], next: null }),
    })
    const client = new SunoClient({
      baseUrl: 'https://example.test',
      token: 'x'.repeat(20),
      fetchImpl,
    })
    const updatedSince = new Date('2026-06-01T12:00:00.000Z')
    for await (const _ of client.listPatients({ updatedSince })) {
      break
    }
    const url = fetchImpl.mock.calls[0]?.[0] as string
    expect(url).toContain('updated_at__gte=')
    expect(url).toContain('ordering=updated_at')
  })

  it('listAppointments threads from_moment and to_moment query params', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ results: [], next: null }),
    })
    const client = new SunoClient({
      baseUrl: 'https://example.test',
      token: 'x'.repeat(20),
      fetchImpl,
    })
    const from = new Date('2026-01-01T00:00:00.000Z')
    const to = new Date('2026-05-01T00:00:00.000Z')
    for await (const _ of client.listAppointments({ fromMoment: from, toMoment: to })) {
      break
    }
    const url = fetchImpl.mock.calls[0]?.[0] as string
    expect(url).toContain('from_moment=')
    expect(url).toContain('to_moment=')
  })

  it('listSaleItems threads service_date window and updated_at__gte when updatedSince set', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ results: [], next: null }),
    })
    const client = new SunoClient({
      baseUrl: 'https://example.test',
      token: 'x'.repeat(20),
      fetchImpl,
    })
    const after = new Date('2025-01-01T00:00:00.000Z')
    const before = new Date('2025-03-31T00:00:00.000Z')
    const updatedSince = new Date('2026-03-01T00:00:00.000Z')
    for await (const _ of client.listSaleItems({
      afterServiceDate: after,
      beforeServiceDate: before,
      updatedSince,
    })) {
      break
    }
    const url = fetchImpl.mock.calls[0]?.[0] as string
    expect(url).toContain('after_service_date=2025-01-01')
    expect(url).toContain('before_service_date=2025-03-31')
    expect(url).toContain('updated_at__gte=')
    expect(url).toContain('ordering=updated_at')
  })

  it('listSaleItems uses ordering=service_date when no updatedSince', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ results: [], next: null }),
    })
    const client = new SunoClient({
      baseUrl: 'https://example.test',
      token: 'x'.repeat(20),
      fetchImpl,
    })
    const after = new Date('2025-01-01T00:00:00.000Z')
    const before = new Date('2025-03-31T00:00:00.000Z')
    for await (const _ of client.listSaleItems({
      afterServiceDate: after,
      beforeServiceDate: before,
    })) {
      break
    }
    const url = fetchImpl.mock.calls[0]?.[0] as string
    expect(url).toContain('ordering=service_date')
    expect(url).not.toContain('updated_at__gte=')
  })

  it('listDevices requests /v1/devices/ with optional patient filter', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ results: [{ id: 1 }], next: null }),
    })
    const client = new SunoClient({
      baseUrl: 'https://example.test',
      token: 'x'.repeat(20),
      fetchImpl,
    })
    for await (const _ of client.listDevices({ patientEhrId: '441094' })) {
      break
    }
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://example.test/v1/devices/?limit=100&patient=441094',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('listNoahSessionsForPatient requests patient-scoped noah-sessions path', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ results: [{ session_id: 1, noah_actions: [] }], next: null }),
    })
    const client = new SunoClient({
      baseUrl: 'https://example.test',
      token: 'x'.repeat(20),
      fetchImpl,
    })
    for await (const _ of client.listNoahSessionsForPatient('12345')) {
      break
    }
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://example.test/v1/patients/12345/noah-sessions/?limit=100',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('throws SunoAuthError on 401', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 401 })
    const client = new SunoClient({
      baseUrl: 'https://example.test',
      token: 'x'.repeat(20),
      fetchImpl,
    })
    await expect(client.verifyCredentials()).rejects.toMatchObject({
      name: 'SunoAuthError',
      request: {
        url: 'https://example.test/v1/patients/',
        params: { limit: '1' },
      },
    })
  })
})
