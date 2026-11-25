import { describe, expect, it } from 'vitest'
import { capJsonKeyDrops } from './jsonDropWarning.js'

describe('json drop warning', () => {
  it('sorts a short list and folds the overflow into the column ancestor', () => {
    expect(
      capJsonKeyDrops(
        't',
        'data',
        new Map([
          ['data.b.<other>', 2],
          ['data.a.<other>', 1],
        ]),
      ),
    ).toEqual([
      { table: 't', column: 'data', path: 'data.a.<other>', count: 1 },
      { table: 't', column: 'data', path: 'data.b.<other>', count: 2 },
    ])
    const many = new Map<string, number>()
    for (let index = 0; index < 21; index += 1)
      many.set(`data.k${String(index).padStart(2, '0')}.<other>`, index + 1)
    const capped = capJsonKeyDrops('t', 'data', many)
    expect(capped).toHaveLength(20)
    expect(capped.find((row) => row.path === 'data.<other>')).toEqual({
      table: 't',
      column: 'data',
      path: 'data.<other>',
      count: 41,
    })
    const kept = [...many.keys()].sort().slice(0, 19)
    expect(capped.filter((row) => row.path !== 'data.<other>').map((row) => row.path)).toEqual(kept)
  })

  it('adds the overflow onto an ancestor that is already in the first 19', () => {
    const counts = new Map<string, number>([['data.<other>', 4]])
    for (let index = 0; index < 20; index += 1) counts.set(`data.z${index}.<other>`, 1)
    const capped = capJsonKeyDrops('t', 'data', counts)
    expect(capped).toHaveLength(19)
    expect(capped.find((row) => row.path === 'data.<other>')).toEqual({
      table: 't',
      column: 'data',
      path: 'data.<other>',
      count: 6,
    })
    expect(capped.some((row) => row.path === 'data.z8.<other>')).toBe(false)
    expect(capped.some((row) => row.path === 'data.z9.<other>')).toBe(false)
  })
})
