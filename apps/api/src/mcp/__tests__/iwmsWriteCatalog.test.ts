import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { parseRouteData, targetPracticeSlug } from '../iwmsWriteCatalog'

describe('IWMS write catalog helpers', () => {
  it('keeps route-parsed data only when it is an object', () => {
    expect(parseRouteData(z.object({ name: z.string() }), { name: 'North' })).toEqual({
      name: 'North',
    })
    expect(parseRouteData(z.object({ name: z.string() }), { name: 1 })).toBeNull()
    expect(parseRouteData(z.string(), 'North')).toBeNull()
    expect(parseRouteData(z.array(z.string()), ['North'])).toBeNull()
    expect(parseRouteData(z.null(), null)).toBeNull()
  })

  it('reads ownerPracticeSlug only when the route schema left a string', () => {
    expect(targetPracticeSlug({ ownerPracticeSlug: 'practice1' })).toBe('practice1')
    expect(targetPracticeSlug({ ownerPracticeSlug: null })).toBeUndefined()
    expect(targetPracticeSlug({})).toBeUndefined()
  })
})
