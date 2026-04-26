import { beforeEach, describe, expect, it, vi } from 'vitest'

const resolveTxt = vi.hoisted(() => vi.fn())

vi.mock('node:dns/promises', () => ({ resolveTxt }))

import { verifyAuthDomainTxtRecord } from '../../services/authDomainSync/DnsVerifier'

describe('verifyAuthDomainTxtRecord', () => {
  beforeEach(() => {
    resolveTxt.mockReset()
  })

  it('returns verified when a TXT record matches the expected value', async () => {
    resolveTxt.mockResolvedValue([['quiver-verify=ABCD']])
    const out = await verifyAuthDomainTxtRecord('_h.example.com', 'quiver-verify=ABCD', {
      timeoutMs: 100,
      retries: 1,
    })
    expect(out.verified).toBe(true)
    expect(out.observedRecords).toEqual(['quiver-verify=ABCD'])
  })

  it('retries and returns not verified on mismatch', async () => {
    resolveTxt.mockResolvedValue([['nope']])
    const out = await verifyAuthDomainTxtRecord('_h.example.com', 'quiver-verify=ABCD', {
      timeoutMs: 100,
      retries: 2,
    })
    expect(out.verified).toBe(false)
    expect(resolveTxt).toHaveBeenCalled()
  })
})
