import { describe, expect, it } from 'vitest'
import { parentById, rowPlacements } from './scopeSelection'

const parents = parentById([
  { id: 'root', parentId: null },
  { id: 'network:east', parentId: 'root' },
  { id: 'practice:a', parentId: 'network:east' },
  { id: 'loc:a', parentId: 'practice:a' },
  { id: 'practice:b', parentId: 'root' },
  { id: 'loc:b', parentId: 'practice:b' },
])

describe('rowPlacements', () => {
  it('nests every listed row under the nearest listed row above it', () => {
    const placed = rowPlacements(
      ['network:east', 'practice:a', 'loc:a', 'practice:b'],
      'root',
      parents,
    )
    expect(placed.get('root')).toEqual({ parentId: null, depth: 0, hasChildren: true })
    expect(placed.get('network:east')).toMatchObject({ parentId: 'root', depth: 1 })
    expect(placed.get('practice:a')).toMatchObject({ parentId: 'network:east', depth: 2 })
    expect(placed.get('loc:a')).toEqual({ parentId: 'practice:a', depth: 3, hasChildren: false })
    expect(placed.get('practice:b')).toMatchObject({
      parentId: 'root',
      depth: 1,
      hasChildren: false,
    })
  })

  it('hangs each pooled selection directly under the total, and its descendants under it', () => {
    const placed = rowPlacements(['practice:a', 'loc:a', 'loc:b'], 'practice:a,loc:b', parents)
    expect(placed.get('practice:a,loc:b')).toMatchObject({ parentId: null, depth: 0 })
    expect(placed.get('practice:a')).toMatchObject({ parentId: 'practice:a,loc:b', depth: 1 })
    expect(placed.get('loc:a')).toMatchObject({ parentId: 'practice:a', depth: 2 })
    // Its practice is not listed, so a lone selected location sits right under the total.
    expect(placed.get('loc:b')).toMatchObject({ parentId: 'practice:a,loc:b', depth: 1 })
  })

  it('skips a missing middle row and uses the next listed ancestor', () => {
    const placed = rowPlacements(['loc:a'], 'root', parents)
    expect(placed.get('loc:a')).toMatchObject({ parentId: 'root', depth: 1 })
  })
})
