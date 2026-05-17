import { describe, expect, it } from 'vitest'
import { orgNetworkQuerySchema } from '../schemas/orgNetwork.js'

describe('orgNetworkQuerySchema', () => {
  it('parses defaults', () => {
    const r = orgNetworkQuerySchema.safeParse({})
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.depth).toBe(5)
      expect(r.data.includeDeactivated).toBe(false)
    }
  })

  it('parses context keys', () => {
    const r = orgNetworkQuerySchema.safeParse({ contexts: 'portfolio,holding', depth: '2' })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.depth).toBe(2)
      expect(r.data.contextCodes).toEqual([0, 7])
    }
  })

  it('rejects unknown context keys', () => {
    const r = orgNetworkQuerySchema.safeParse({ contexts: 'not-a-context' })
    expect(r.success).toBe(false)
  })
})
