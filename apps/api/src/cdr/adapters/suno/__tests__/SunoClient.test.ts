import { describe, expect, it, vi } from 'vitest'
import { SunoAuthError, SunoClient } from '../SunoClient'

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

  it('throws SunoAuthError on 401', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 401 })
    const client = new SunoClient({
      baseUrl: 'https://example.test',
      token: 'x'.repeat(20),
      fetchImpl,
    })
    await expect(client.verifyCredentials()).rejects.toBeInstanceOf(SunoAuthError)
  })
})
