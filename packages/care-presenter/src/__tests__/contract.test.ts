import { describe, expect, it } from 'vitest'
import {
  findPresentable,
  isPresentable,
  listPresentable,
  type PresentableScreen,
} from '../contract'
import { SCREEN_REGISTRY } from '../screens'
import { TEST_SCREENS } from '../testScreens/testScreens'

const opts = { includeTestScreens: true }
const base = TEST_SCREENS[0]!
const variant = (patch: Partial<PresentableScreen>): PresentableScreen => ({ ...base, ...patch })

describe('presentable-screen contract checks (AC-01, AC-02, AC-04)', () => {
  it('lists a screen only when it has a name, description, and preview (AC-01)', () => {
    expect(isPresentable(variant({ name: ' ' }), opts)).toBe(false)
    expect(isPresentable(variant({ description: '' }), opts)).toBe(false)
    expect(isPresentable(variant({ previewViewModel: undefined as never }), opts)).toBe(false)
    expect(isPresentable(variant({}), opts)).toBe(true)
  })

  it('never lists a screen that is not marked patient-safe (AC-02)', () => {
    expect(isPresentable(variant({ patientSafe: false }), opts)).toBe(false)
  })

  it('withdraws a switched-off screen with no change to the presenter (AC-04, C13)', () => {
    const registry = [variant({ key: 'x', enabled: true }), variant({ key: 'y', enabled: false })]
    expect(listPresentable(registry, opts).map((s) => s.key)).toEqual(['x'])
    expect(findPresentable(registry, 'y', opts)).toBeNull()
  })

  it('adding a new contract-compliant screen needs no presenter change (AC-03)', () => {
    const added = variant({ key: 'brand-new', sortOrder: 999 })
    const list = listPresentable([...SCREEN_REGISTRY, added], opts)
    expect(list[list.length - 1]?.key).toBe('brand-new')
  })

  it('hides test screens outside test and demo use (AC-74, QVR-225-AC2, QVR-224-AC7d)', () => {
    const prod = listPresentable(SCREEN_REGISTRY, { includeTestScreens: false })
    expect(prod.map((s) => s.key)).toContain('p01-before-testing')
    expect(prod.map((s) => s.key)).toContain('p02-unaided-results')
    expect(prod.filter((s) => s.isTestScreen)).toEqual([])
    expect(listPresentable(SCREEN_REGISTRY, opts).length).toBeGreaterThanOrEqual(7)
  })
})

describe('built-in test screens (AC-72, AC-73)', () => {
  it('all meet the contract and carry no patient data', () => {
    for (const s of TEST_SCREENS) {
      expect(isPresentable(s, opts)).toBe(true)
      expect(s.providerNotes).toBeTruthy()
      expect(JSON.stringify(s.previewViewModel)).not.toMatch(/dob|birth|givenName|familyName/i)
    }
  })

  it('includes a screen that goes from Not ready to Ready (AC-09)', () => {
    const live = TEST_SCREENS.find((s) => s.key === 'test-live')!
    expect(live.readiness({ data: undefined, testSessionLabel: 'x' })).toBe('not_ready')
    expect(live.readiness({ data: { ready: true }, testSessionLabel: 'x' })).toBe('ready')
  })
})
