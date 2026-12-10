import { describe, expect, it } from 'vitest'
import { hasUnsafeNextUrlChars } from '../index.js'

describe('hasUnsafeNextUrlChars (Bob code R1 SF-6)', () => {
  it('rejects backslashes and ASCII control characters while allowing normal paths', () => {
    expect(hasUnsafeNextUrlChars('/clinical-review/pat1?practice=org1')).toBe(false)
    expect(hasUnsafeNextUrlChars('/\\evil.example')).toBe(true)
    expect(hasUnsafeNextUrlChars('/path\twith-tab')).toBe(true)
    expect(hasUnsafeNextUrlChars('/path\nwith-lf')).toBe(true)
    expect(hasUnsafeNextUrlChars('/path\rwith-cr')).toBe(true)
    expect(hasUnsafeNextUrlChars('/path\u0000with-nul')).toBe(true)
    expect(hasUnsafeNextUrlChars('/path\u007fwith-del')).toBe(true)
  })
})
