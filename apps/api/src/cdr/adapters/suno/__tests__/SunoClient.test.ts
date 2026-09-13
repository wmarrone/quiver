import { describe, expect, it, vi } from 'vitest'
import { SunoClient } from '../SunoClient'

function jsonOk(body: unknown) {
  return {
    ok: true,
    status: 200,
    json: async () => body,
  }
}

describe('SunoClient', () => {
  it('probeConnection takes practice from the first clinic and succeeds when patients are empty', async () => {
    const fetchImpl = vi.fn().mockImplementation(async (url: string) => {
      if (String(url).includes('/v1/clinics/')) {
        return jsonOk({
          results: [
            {
              id: 2358,
              practice: { id: 1333, name: 'Hub Hearing', timezone: 'us/central' },
            },
          ],
        })
      }
      return jsonOk({ results: [] })
    })
    const client = new SunoClient({
      baseUrl: 'https://example.test',
      token: 'x'.repeat(20),
      fetchImpl,
      maxRetries: 0,
      maxRateLimitRetries: 0,
    })
    const result = await client.probeConnection()
    expect(result.practice).toEqual({
      id: '1333',
      name: 'Hub Hearing',
      timezone: 'us/central',
    })
    expect(result.probes.clinic.ok).toBe(true)
    expect(result.probes.staff.ok).toBe(true)
    expect(result.probes.patient.ok).toBe(true)
  })

  it('probeConnection fails clinics when results are empty', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonOk({ results: [] }))
    const client = new SunoClient({
      baseUrl: 'https://example.test',
      token: 'x'.repeat(20),
      fetchImpl,
      maxRetries: 0,
      maxRateLimitRetries: 0,
    })
    const result = await client.probeConnection()
    expect(result.practice).toBeNull()
    expect(result.probes.clinic.ok).toBe(false)
    expect(result.probes.clinic.error).toMatch(/No clinics returned/)
    expect(result.probes.clinic.error).toContain('/v1/clinics/')
  })

  it('probeConnection isolates a staff 403 and still returns clinic practice', async () => {
    const fetchImpl = vi.fn().mockImplementation(async (url: string) => {
      if (String(url).includes('/v1/staff/')) {
        return { ok: false, status: 403 }
      }
      if (String(url).includes('/v1/clinics/')) {
        return jsonOk({
          results: [{ id: 1, practice: { id: 42, name: 'Acme' } }],
        })
      }
      return jsonOk({ results: [{ id: 9 }] })
    })
    const client = new SunoClient({
      baseUrl: 'https://example.test',
      token: 'x'.repeat(20),
      fetchImpl,
      maxRetries: 0,
      maxRateLimitRetries: 0,
    })
    const result = await client.probeConnection()
    expect(result.practice?.id).toBe('42')
    expect(result.probes.clinic.ok).toBe(true)
    expect(result.probes.staff.ok).toBe(false)
    expect(result.probes.staff.error).toBe(
      'Suno returned 403 GET https://example.test/v1/staff/ (limit=1)',
    )
    expect(result.probes.patient.ok).toBe(true)
  })

  it('probeConnection includes cause.code on a clinics network error', async () => {
    const fetchFailed = Object.assign(new TypeError('fetch failed'), {
      cause: { code: 'ENOTFOUND' },
    })
    const fetchImpl = vi.fn().mockImplementation(async (url: string) => {
      if (String(url).includes('/v1/clinics/')) {
        throw fetchFailed
      }
      return jsonOk({ results: [] })
    })
    const client = new SunoClient({
      baseUrl: 'https://example.test',
      token: 'x'.repeat(20),
      fetchImpl,
      maxRetries: 0,
      maxRateLimitRetries: 0,
    })
    const result = await client.probeConnection()
    expect(result.probes.clinic.ok).toBe(false)
    expect(result.probes.clinic.error).toContain('ENOTFOUND')
    expect(result.probes.clinic.error).toContain('/v1/clinics/')
    expect(result.practice).toBeNull()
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

  it('does not retry a 503 on the same URL', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
    })
    const client = new SunoClient({
      baseUrl: 'https://example.test',
      token: 'x'.repeat(20),
      fetchImpl,
      maxRetries: 5,
      maxRateLimitRetries: 2,
    })
    await expect(async () => {
      for await (const _ of client.listPatients({ pageSize: 1 })) {
        break
      }
    }).rejects.toMatchObject({ name: 'SunoServerError', status: 503 })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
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

  it('listPatients sends has_noah_data=true when hasNoahData is set', async () => {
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
    for await (const _ of client.listPatients({ hasNoahData: true })) {
      break
    }
    const url = fetchImpl.mock.calls[0]?.[0] as string
    expect(url).toContain('has_noah_data=true')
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

  it('listInsurancePolicies requests /v1/insurance-policies/ with patient filter', async () => {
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
    for await (const _ of client.listInsurancePolicies({ patientEhrId: '1803042' })) {
      break
    }
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://example.test/v1/insurance-policies/?limit=100&patient=1803042',
      expect.objectContaining({ method: 'GET' }),
    )
    const url = fetchImpl.mock.calls[0]?.[0] as string
    expect(url).not.toContain('updated_at__gte')
  })

  it('listInsurancePolicies can omit patient for the unscoped list', async () => {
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
    for await (const _ of client.listInsurancePolicies({ updatedSince })) {
      break
    }
    const url = fetchImpl.mock.calls[0]?.[0] as string
    expect(url).toContain('/v1/insurance-policies/')
    expect(url).toContain('updated_at__gte=')
    expect(url).not.toContain('patient=')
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

  it('formats a 401 on clinics as a probe error with the request URL', async () => {
    const fetchImpl = vi.fn().mockImplementation(async (url: string) => {
      if (String(url).includes('/v1/clinics/')) {
        return { ok: false, status: 401 }
      }
      return jsonOk({ results: [] })
    })
    const client = new SunoClient({
      baseUrl: 'https://example.test',
      token: 'x'.repeat(20),
      fetchImpl,
      maxRetries: 0,
      maxRateLimitRetries: 0,
    })
    const result = await client.probeConnection()
    expect(result.probes.clinic.error).toBe(
      'Suno returned 401 GET https://example.test/v1/clinics/ (limit=1)',
    )
  })

  it('listTags two-pass union yields each tag id once (omit then is_active=false)', async () => {
    const fetchImpl = vi.fn().mockImplementation(async (url: string) => {
      const href = String(url)
      expect(href).toContain('/v1/tags/')
      if (href.includes('is_active=false')) {
        return jsonOk({
          count: 2,
          results: [
            { id: 1, name: 'VIP', is_active: true },
            { id: 2, name: 'Closed', is_active: false },
          ],
        })
      }
      return jsonOk({ count: 1, results: [{ id: 1, name: 'VIP', is_active: true }] })
    })
    const client = new SunoClient({
      baseUrl: 'https://example.test',
      token: 'x'.repeat(20),
      fetchImpl,
    })
    const rows: Array<{ id: number; is_active?: boolean }> = []
    for await (const row of client.listTags()) {
      rows.push(row as { id: number; is_active?: boolean })
    }
    expect(rows.map((r) => r.id)).toEqual([1, 2])
    expect(rows[0]?.is_active).toBe(true)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(String(fetchImpl.mock.calls[0]?.[0])).not.toContain('is_active=')
    expect(String(fetchImpl.mock.calls[1]?.[0])).toContain('is_active=false')
  })

  it('listClinics succeeds on an empty { count: 0, results: [] } page', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonOk({ count: 0, results: [] }))
    const client = new SunoClient({
      baseUrl: 'https://example.test',
      token: 'x'.repeat(20),
      fetchImpl,
    })
    const yielded: unknown[] = []
    for await (const row of client.listClinics()) {
      yielded.push(row)
    }
    expect(yielded).toEqual([])
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(String(fetchImpl.mock.calls[0]?.[0])).not.toContain('is_active=')
    expect(String(fetchImpl.mock.calls[1]?.[0])).toContain('is_active=false')
  })

  it('listClinics two-pass union yields each clinic id once and keeps updatedSince on both passes', async () => {
    const fetchImpl = vi.fn().mockImplementation(async (url: string) => {
      const href = String(url)
      expect(href).toContain('updated_at__gte=')
      if (href.includes('is_active=false')) {
        return jsonOk({
          count: 2,
          results: [
            { id: 1, name: 'Main' },
            { id: 2, name: 'Closed' },
          ],
        })
      }
      return jsonOk({ count: 1, results: [{ id: 1, name: 'Main' }] })
    })
    const client = new SunoClient({
      baseUrl: 'https://example.test',
      token: 'x'.repeat(20),
      fetchImpl,
    })
    const ids: unknown[] = []
    for await (const row of client.listClinics({
      updatedSince: new Date('2026-01-01T00:00:00.000Z'),
    })) {
      ids.push((row as { id: number }).id)
    }
    expect(ids).toEqual([1, 2])
  })

  it('listManagedCarePlans yields each ehr id once across the two-pass union', async () => {
    const fetchImpl = vi.fn().mockImplementation(async (url: string) => {
      const href = String(url)
      if (href.includes('is_active=false')) {
        return jsonOk({
          count: 2,
          results: [
            { id: 1, name: 'Active' },
            { id: 2, name: 'Inactive' },
          ],
        })
      }
      return jsonOk({ count: 1, results: [{ id: 1, name: 'Active' }] })
    })
    const client = new SunoClient({
      baseUrl: 'https://example.test',
      token: 'x'.repeat(20),
      fetchImpl,
    })
    const ids: unknown[] = []
    for await (const row of client.listManagedCarePlans()) {
      ids.push((row as { id: number }).id)
    }
    expect(ids).toEqual([1, 2])
  })

  it('listReferralSources yields each ehr id once across the two-pass union', async () => {
    const fetchImpl = vi.fn().mockImplementation(async (url: string) => {
      const href = String(url)
      if (href.includes('is_active=false')) {
        return jsonOk({ count: 1, results: [{ id: 9, name: 'Closed' }] })
      }
      return jsonOk({ count: 1, results: [{ id: 8, name: 'Open' }] })
    })
    const client = new SunoClient({
      baseUrl: 'https://example.test',
      token: 'x'.repeat(20),
      fetchImpl,
    })
    const ids: unknown[] = []
    for await (const row of client.listReferralSources()) {
      ids.push((row as { id: number }).id)
    }
    expect(ids.sort()).toEqual([8, 9])
  })

  it('throws when paginate results is not an array', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonOk({ count: 0 }))
    const client = new SunoClient({
      baseUrl: 'https://example.test',
      token: 'x'.repeat(20),
      fetchImpl,
    })
    await expect(async () => {
      for await (const _ of client.listClinics()) {
        break
      }
    }).rejects.toThrow(/Expected results array/)
  })
})
