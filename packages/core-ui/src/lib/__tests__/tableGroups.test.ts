import { describe, expect, it } from 'vitest'
import { groupEdge, groupSpans } from '../tableGroups'

type Col = { key: string; group: string }

const cols: Col[] = [
  { key: 'a', group: 'Demand' },
  { key: 'b', group: 'Demand' },
  { key: 'c', group: 'Capacity' },
  { key: 'd', group: 'Efficiency' },
  { key: 'e', group: 'Efficiency' },
  { key: 'f', group: 'Efficiency' },
]

describe('groupSpans', () => {
  it('collapses consecutive columns by group', () => {
    expect(groupSpans(cols, (c) => c.group)).toEqual([
      { group: 'Demand', span: 2 },
      { group: 'Capacity', span: 1 },
      { group: 'Efficiency', span: 3 },
    ])
  })
})

describe('groupEdge', () => {
  it('marks start/end/both relative to neighbors', () => {
    expect(groupEdge(cols, 0, (c) => c.group)).toBe('start')
    expect(groupEdge(cols, 1, (c) => c.group)).toBe('end')
    expect(groupEdge(cols, 2, (c) => c.group)).toBe('both')
    expect(groupEdge(cols, 3, (c) => c.group)).toBe('start')
    expect(groupEdge(cols, 4, (c) => c.group)).toBe('none')
    expect(groupEdge(cols, 5, (c) => c.group)).toBe('end')
  })
})
