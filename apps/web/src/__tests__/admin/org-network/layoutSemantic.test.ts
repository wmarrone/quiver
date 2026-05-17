import {
  applySemanticPositions,
  orgTypeVerticalBand,
} from '@quiver/core-ui/components/org-network-graph'
import { describe, expect, it } from 'vitest'

describe('orgTypeVerticalBand', () => {
  it('places practices at bottom and networks at top', () => {
    expect(orgTypeVerticalBand('network')).toBe(0)
    expect(orgTypeVerticalBand('aud_practice')).toBe(2)
    expect(orgTypeVerticalBand('support_service')).toBe(1)
  })
})

describe('applySemanticPositions', () => {
  it('compresses vertical spacing when only top and bottom bands are used', () => {
    const nodes = [
      { id: 'net-a', orgTypeKey: 'network' },
      { id: 'prac-a', orgTypeKey: 'ent_practice' },
    ]
    const base = new Map([
      ['net-a', { x: 300, y: 100 }],
      ['prac-a', { x: 300, y: 400 }],
    ])
    const out = applySemanticPositions(base, nodes, { compact: true })
    const netY = out.get('net-a')!.y
    const pracY = out.get('prac-a')!.y
    expect(pracY - netY).toBeLessThan(200)
  })

  it('places support services on opposite horizontal wings', () => {
    const nodes = [
      { id: 'net-a', orgTypeKey: 'network' },
      { id: 'svc-left', orgTypeKey: 'support_service' },
      { id: 'svc-right', orgTypeKey: 'support_service' },
      { id: 'prac-a', orgTypeKey: 'aud_practice' },
    ]
    const base = new Map([
      ['net-a', { x: 300, y: 100 }],
      ['svc-left', { x: 300, y: 200 }],
      ['svc-right', { x: 320, y: 210 }],
      ['prac-a', { x: 300, y: 400 }],
    ])
    const out = applySemanticPositions(base, nodes)
    const left = out.get('svc-left')!
    const right = out.get('svc-right')!
    expect(left.x).toBeLessThan(out.get('net-a')!.x)
    expect(right.x).toBeGreaterThan(out.get('net-a')!.x)
    expect(out.get('prac-a')!.y).toBeGreaterThan(out.get('net-a')!.y)
  })
})
