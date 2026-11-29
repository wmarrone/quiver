import { describe, expect, it } from 'vitest'
import { resolvePeerOrigin } from '../config'
import { CARE_SCREENS, SCREEN_REGISTRY, includeTestScreensFor } from '../screens'
import { listPresentable } from '../contract'

describe('resolvePeerOrigin', () => {
  const base = { devDefault: 'http://localhost:3002', isDev: false, name: 'VITE_X' }

  it('returns the exact origin and drops any path', () => {
    expect(resolvePeerOrigin({ ...base, configured: 'https://care.arwaud.com/present' })).toBe(
      'https://care.arwaud.com',
    )
  })

  it('fails loudly when a deployed build has no value, instead of guessing', () => {
    expect(() => resolvePeerOrigin({ ...base, configured: undefined })).toThrow(/VITE_X is not set/)
    expect(() => resolvePeerOrigin({ ...base, configured: '  ' })).toThrow(/not set/)
  })

  it('uses the local default only in development', () => {
    expect(resolvePeerOrigin({ ...base, isDev: true, configured: undefined })).toBe(
      'http://localhost:3002',
    )
  })

  it('refuses a plain http origin outside development', () => {
    expect(() => resolvePeerOrigin({ ...base, configured: 'http://care.arwaud.com' })).toThrow(
      /https/,
    )
  })

  it('refuses a value that is not a URL', () => {
    expect(() => resolvePeerOrigin({ ...base, configured: 'not a url' })).toThrow(/valid URL/)
  })
})

describe('test screens in production (AC-74)', () => {
  it('lists no test screens for a prod build and some for test and dev', () => {
    const prod = listPresentable(SCREEN_REGISTRY, {
      includeTestScreens: includeTestScreensFor('prod'),
    })
    expect(prod.filter((s) => s.isTestScreen)).toEqual([])
    expect(prod).toHaveLength(CARE_SCREENS.length)
    for (const env of ['test', 'dev']) {
      const list = listPresentable(SCREEN_REGISTRY, {
        includeTestScreens: includeTestScreensFor(env),
      })
      expect(list.some((s) => s.isTestScreen)).toBe(true)
    }
  })
})
