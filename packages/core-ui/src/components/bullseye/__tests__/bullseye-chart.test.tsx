import type { BullseyeBandId } from '@quiver/types'
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { BullseyeChart, type BullseyeHighlight } from '../bullseye-chart'

const CATALOG = { rings: 3, breakpoints: [5, 10, 15] } as const

function renderChart(
  highlight: BullseyeHighlight,
  rings: number = CATALOG.rings,
  breakpoints: number[] = [...CATALOG.breakpoints],
) {
  return render(<BullseyeChart rings={rings} breakpoints={breakpoints} highlight={highlight} />)
}

function forestPaths(container: HTMLElement) {
  return Array.from(container.querySelectorAll('path')).filter(
    (path) => path.getAttribute('fill') === 'var(--forest)',
  )
}

function centerCircle(container: HTMLElement) {
  const circle = container.querySelector('circle')
  expect(circle).not.toBeNull()
  return circle as SVGCircleElement
}

describe('BullseyeChart ring highlight', () => {
  it('paints the selected band wedge in the center when the score is ring 0', () => {
    const { container } = renderChart({ bandId: 'mid', sign: 'over', ring: 0 })
    const wedges = forestPaths(container)
    expect(wedges).toHaveLength(1)
    expect(wedges[0]?.getAttribute('d')).toMatch(/^M 200 200 L /)
    expect(wedges[0]?.getAttribute('d')).toContain('A 40 40')

    const disk = centerCircle(container)
    expect(disk.getAttribute('fill')).toBe('var(--card)')
    expect(disk.getAttribute('stroke')).toBe('var(--night-steel)')
    expect(disk.getAttribute('r')).toBe('40')

    const highUnder = renderChart({ bandId: 'high', sign: 'under', ring: 0 })
    const other = forestPaths(highUnder.container)
    expect(other).toHaveLength(1)
    expect(other[0]?.getAttribute('d')).not.toBe(wedges[0]?.getAttribute('d'))
  })

  it('paints the center wedge above the center disk', () => {
    const { container } = renderChart({ bandId: 'mid', sign: 'over', ring: 0 })
    const disk = centerCircle(container)
    const wedge = forestPaths(container)[0]
    expect(wedge).toBeDefined()
    expect(disk.parentElement).not.toBeNull()
    expect(wedge?.parentElement).toBe(disk.parentElement)
    const children = Array.from(disk.parentElement?.children ?? [])
    expect(children.indexOf(disk)).toBeGreaterThanOrEqual(0)
    expect(children.indexOf(disk)).toBeLessThan(children.indexOf(wedge as Element))
  })

  it('paints the low over wedge for an exact-zero highlight', () => {
    const mid = renderChart({ bandId: 'mid', sign: 'over', ring: 0 })
    const { container } = renderChart({ bandId: 'low', sign: 'over', ring: 0 })
    const wedges = forestPaths(container)
    expect(wedges).toHaveLength(1)
    expect(wedges[0]?.getAttribute('d')).toMatch(/^M 200 200 L /)
    expect(wedges[0]?.getAttribute('d')).toContain('A 40 40')
    expect(wedges[0]?.getAttribute('d')).not.toBe(forestPaths(mid.container)[0]?.getAttribute('d'))
  })

  it('leaves the center unselected when no band is highlighted', () => {
    const { container } = renderChart(null)
    expect(forestPaths(container)).toHaveLength(0)
    const disk = centerCircle(container)
    expect(disk.getAttribute('r')).toBe('40')
    expect(disk.getAttribute('fill')).toBe('var(--card)')
    expect(container.querySelectorAll('path')).toHaveLength(18)
    const centerPaths = Array.from(container.querySelectorAll('path')).filter((path) =>
      path.getAttribute('d')?.startsWith('M 200 200'),
    )
    expect(centerPaths).toHaveLength(0)
  })

  it('skips a band that is not in the sector table', () => {
    const { container } = renderChart({
      bandId: 'not-a-band' as BullseyeBandId,
      sign: 'over',
      ring: 0,
    })
    expect(forestPaths(container)).toHaveLength(0)
    expect(centerCircle(container).getAttribute('fill')).toBe('var(--card)')
  })

  it('keeps ring 1 and the outer ring on their own wedges', () => {
    const ring1 = renderChart({ bandId: 'low', sign: 'under', ring: 1 })
    const ring1Fill = 'color-mix(in oklch, var(--forest-tint) 18%, var(--forest))'
    const ring1Paths = Array.from(ring1.container.querySelectorAll('path')).filter(
      (path) => path.getAttribute('fill') === ring1Fill,
    )
    expect(ring1Paths).toHaveLength(1)
    expect(forestPaths(ring1.container)).toHaveLength(0)
    expect(
      Array.from(ring1.container.querySelectorAll('path')).some((path) =>
        path.getAttribute('d')?.startsWith('M 200 200'),
      ),
    ).toBe(false)
    const ring1Disk = centerCircle(ring1.container)
    expect(ring1Disk.getAttribute('r')).toBe('40')
    expect(ring1Disk.getAttribute('fill')).toBe('var(--card)')
    expect(ring1.container.querySelectorAll('path')).toHaveLength(18)

    const ring3 = renderChart({ bandId: 'high', sign: 'over', ring: 3 })
    const ring3Fill = 'color-mix(in oklch, var(--forest-tint) 80%, var(--forest))'
    const ring3Paths = Array.from(ring3.container.querySelectorAll('path')).filter(
      (path) => path.getAttribute('fill') === ring3Fill,
    )
    expect(ring3Paths).toHaveLength(1)
    expect(centerCircle(ring3.container).getAttribute('r')).toBe('40')
    expect(centerCircle(ring3.container).getAttribute('fill')).toBe('var(--card)')
  })

  it('keeps equal ring spacing when the ring count changes', () => {
    const { container } = renderChart({ bandId: 'mid', sign: 'over', ring: 0 }, 4, [5, 10, 15, 20])
    expect(centerCircle(container).getAttribute('r')).toBe('32')
    const wedge = forestPaths(container)[0]
    expect(wedge?.getAttribute('d')).toContain('A 32 32')
  })
})
