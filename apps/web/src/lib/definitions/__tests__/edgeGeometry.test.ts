import { describe, expect, it } from 'vitest'
import {
  computeEdgePath,
  sortEdgesForPaint,
  type EdgeVisualState,
  type RectLike,
} from '../edgeGeometry'

const container = { left: 100, top: 50 }

function rect(left: number, top: number, width = 220, height = 60): RectLike {
  return { left, right: left + width, top, height }
}

describe('edgeGeometry', () => {
  it('routes cross-column and column-skipping edges right-to-left and reverse rule-to-datapoint edges between facing sides', () => {
    const kpiRect = rect(100, 50) // relative left=0, right=220, y=30
    const dpRect = rect(400, 150) // relative left=300, right=520, y=130
    const ruleRect = rect(700, 250) // relative left=600, right=820, y=230

    // Rule (col 2) -> Datapoint (col 1): from.left (600) to to.right (520), dx = max(40, 80*0.45=36) = 40
    expect(computeEdgePath(ruleRect, dpRect, 2, 1, container)).toBe(
      'M600,230 C560,230 560,130 520,130',
    )

    // Column-skipping Rule (col 2) -> KPI (col 0): from.left (600) to to.right (220), dx = 380*0.45 = 171
    expect(computeEdgePath(ruleRect, kpiRect, 2, 0, container)).toBe(
      'M600,230 C429,230 391,30 220,30',
    )

    // Reverse edge Datapoint (col 1) -> Rule (col 2): from.right (520) to to.left (600), dx = 40
    expect(computeEdgePath(dpRect, ruleRect, 1, 2, container)).toBe(
      'M520,130 C560,130 560,230 600,230',
    )
  })

  it('bulges same-column KPI edges right and Rule edges left toward the inner gap and sorts active edges on top', () => {
    const kpiA = rect(100, 50) // relative right=220, y=30
    const kpiB = rect(100, 130) // relative right=220, y=110 -> dy=80 -> bow=24+10=34
    expect(computeEdgePath(kpiA, kpiB, 0, 0, container)).toBe('M220,30 C254,30 254,110 220,110')

    const dpA = rect(400, 50) // relative right=520, y=30
    const dpB = rect(400, 130) // relative right=520, y=110 -> bow=34
    expect(computeEdgePath(dpA, dpB, 1, 1, container)).toBe('M520,30 C554,30 554,110 520,110')

    const ruleA = rect(700, 50) // relative left=600, y=30
    const ruleB = rect(700, 530) // relative left=600, y=510 -> dy=480 -> bow=24+min(40,60)=64
    expect(computeEdgePath(ruleA, ruleB, 2, 2, container)).toBe('M600,30 C536,30 536,510 600,510')

    const unsorted: Array<{ id: string; state: EdgeVisualState }> = [
      { id: 'up', state: 'upstream' },
      { id: 'def', state: 'default' },
      { id: 'brk', state: 'broken' },
      { id: 'faint', state: 'faint' },
      { id: 'down', state: 'downstream' },
    ]
    expect(sortEdgesForPaint(unsorted).map((e) => e.id)).toEqual([
      'faint',
      'def',
      'up',
      'down',
      'brk',
    ])
  })
})
