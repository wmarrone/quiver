import { describe, expect, it } from 'vitest'
import { patchCdrEhrUserRequestSchema } from '../schemas/cdrEhrUsers.js'

describe('patchCdrEhrUserRequestSchema', () => {
  it('accepts isProvider boolean', () => {
    const parsed = patchCdrEhrUserRequestSchema.safeParse({ isProvider: true })
    expect(parsed.success).toBe(true)
  })

  it('rejects unknown keys', () => {
    const parsed = patchCdrEhrUserRequestSchema.safeParse({ isProvider: true, extra: 1 })
    expect(parsed.success).toBe(false)
  })
})
