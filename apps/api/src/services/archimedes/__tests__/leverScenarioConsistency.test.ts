import { improvedLeverValue, type ArchimedesLeverKey } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { DEFAULT_DIFFICULTY, DEFAULT_INPUTS } from '../defaults'
import { runSimulate } from '../runSimulate'

/**
 * A scenario seeded from the shared tornado improvement helper, simulated in
 * demand mode, must reproduce the sensitivity impact shown in the lever matrix.
 */
describe('lever scenario vs sensitivity consistency', () => {
  const keys: ArchimedesLeverKey[] = [
    'closeRate',
    'availNew',
    'atp',
    'timeNewHelped',
    'repurchaseRate',
  ]

  it.each(keys)(
    'scenario seeded from %s matches sensitivity.raw impact under demand mode',
    (key) => {
      const tornadoPct = 10
      const base = { ...DEFAULT_INPUTS, usedHours: 0 }
      const nv = improvedLeverValue(base, key, tornadoPct)

      const res = runSimulate({
        base,
        horizon: 36,
        tornadoPct,
        difficulty: DEFAULT_DIFFICULTY,
        includeSensitivity: true,
        throughputSource: 'demand',
        scenarios: [
          {
            id: 'from-lever',
            name: `${key} +${tornadoPct}%`,
            color: '#2563eb',
            vals: { [key]: nv },
          },
        ],
      })

      expect(res.sensitivity).not.toBeNull()
      const row = res.sensitivity!.raw.find((r) => r.key === key)
      expect(row).toBeDefined()

      const created = res.scenarios.find((s) => s.id === 'from-lever')
      expect(created).toBeDefined()
      const delta = created!.sim.cumRev - res.base.cumRev
      expect(delta).toBeCloseTo(row!.impact, 5)
    },
  )
})
