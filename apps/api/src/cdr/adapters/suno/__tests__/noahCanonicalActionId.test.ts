import { describe, expect, it } from 'vitest'
import { extractNoahCanonicalActionId } from '../sunoNoahXmlDecode'

describe('extractNoahCanonicalActionId', () => {
  it('prefers action_id UUID over numeric Suno row id', () => {
    expect(
      extractNoahCanonicalActionId({
        id: 3058275,
        action_id: '2aeca1ab-b8b7-492e-83e0-d892c1cffdb6',
      }),
    ).toBe('2aeca1ab-b8b7-492e-83e0-d892c1cffdb6')
  })

  it('falls back to Suno row id when action_id missing', () => {
    expect(extractNoahCanonicalActionId({ id: 3058275 })).toBe('3058275')
  })
})
