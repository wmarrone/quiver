import { describe, expect, it } from 'vitest'
import { vcpPlanKindLabel } from './vcpPlanKind'

describe('vcpPlanKindLabel', () => {
  it('labels planner plans as from clinic actuals and calculator plans as virtual', () => {
    expect(vcpPlanKindLabel('planner')).toBe('From actuals')
    expect(vcpPlanKindLabel('calculator')).toBe('Virtual')
  })
})
