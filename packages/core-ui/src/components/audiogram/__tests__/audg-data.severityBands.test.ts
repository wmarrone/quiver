import { describe, expect, it } from 'vitest'
import { AUDIOGRAM_SEVERITY_BANDS } from '../audg-data.js'

describe('QVR-224-AC1d: AUDIOGRAM_SEVERITY_BANDS derived from @quiver/types matches literal table', () => {
  it('deep-equals the exact 7-row audiogram severity bands table with y1 and y2 keys', () => {
    expect(AUDIOGRAM_SEVERITY_BANDS).toEqual([
      { y1: -10, y2: 15, label: 'Normal', fill: '#94a3b8', fillOpacity: 0.06 },
      { y1: 16, y2: 25, label: 'Slight', fill: '#94a3b8', fillOpacity: 0.08 },
      { y1: 26, y2: 40, label: 'Mild', fill: '#fbbf24', fillOpacity: 0.08 },
      { y1: 41, y2: 55, label: 'Moderate', fill: '#fb923c', fillOpacity: 0.09 },
      { y1: 56, y2: 70, label: 'Moderately severe', fill: '#f97316', fillOpacity: 0.1 },
      { y1: 71, y2: 90, label: 'Severe', fill: '#ef4444', fillOpacity: 0.1 },
      { y1: 91, y2: 120, label: 'Profound', fill: '#dc2626', fillOpacity: 0.11 },
    ])
  })
})
