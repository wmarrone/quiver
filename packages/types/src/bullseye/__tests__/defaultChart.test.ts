import { describe, expect, it } from 'vitest'
import {
  PLATFORM_SETTING_BY_KEY,
  PLATFORM_SETTING_DEFINITIONS,
  type PlatformSettingDefinition,
} from '../../platformSettingsCatalog.js'
import {
  BULLSEYE_BREAKPOINT_MAX,
  BULLSEYE_FALLBACK_CHART,
  BULLSEYE_RING_MAX,
  bullseyeDefaultChartSchema,
  resizeBreakpoints,
} from '../defaultChart.js'

const seed = BULLSEYE_FALLBACK_CHART

describe('bullseyeDefaultChartSchema', () => {
  it('accepts the catalog fallback and the cap edges', () => {
    expect(bullseyeDefaultChartSchema.safeParse(seed).success).toBe(true)
    expect(
      bullseyeDefaultChartSchema.safeParse({ rings: 4, breakpoints: [3, 6, 10, 15] }).success,
    ).toBe(true)
    expect(bullseyeDefaultChartSchema.safeParse({ rings: 1, breakpoints: [200] }).success).toBe(
      true,
    )
    expect(
      bullseyeDefaultChartSchema.safeParse({ rings: 2, breakpoints: [0.5, 200] }).success,
    ).toBe(true)
  })

  it('rejects out of range, length, order, type, and extra keys', () => {
    const rejected = [
      { rings: 1, breakpoints: [0] },
      { rings: 1, breakpoints: [-0.5] },
      { rings: 1, breakpoints: [200.5] },
      { rings: 0, breakpoints: [] },
      { rings: 11, breakpoints: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
      { rings: 2, breakpoints: [5] },
      { rings: 2, breakpoints: [5, 5] },
      { rings: 1, breakpoints: ['5'] },
      { rings: 1, breakpoints: [Number.NaN] },
      { rings: 1, breakpoints: [Number.POSITIVE_INFINITY] },
      { rings: 3, breakpoints: [5, 10, 15], weights: { '1000': 1 } },
    ]
    for (const value of rejected) {
      expect(bullseyeDefaultChartSchema.safeParse(value).success).toBe(false)
    }
  })

  it('reports breakpoint issues on the breakpoints path', () => {
    const parsed = bullseyeDefaultChartSchema.safeParse({ rings: 2, breakpoints: [5, 5] })
    expect(parsed.success).toBe(false)
    if (!parsed.success) {
      expect(parsed.error.issues.some((issue) => issue.path[0] === 'breakpoints')).toBe(true)
      expect(parsed.error.issues.some((issue) => issue.path[1] === 1)).toBe(true)
    }
  })
})

describe('resizeBreakpoints', () => {
  it('trims, seeds an empty list, and appends the last positive gap', () => {
    expect(resizeBreakpoints([3, 6, 10, 15, 99], 4, seed)).toEqual([3, 6, 10, 15])
    expect(resizeBreakpoints([], 3, seed)).toEqual([5, 10, 15])
    expect(resizeBreakpoints([3, 6, 10, 15], 5, seed)).toEqual([3, 6, 10, 15, 20])
    expect(resizeBreakpoints([3, 6, 10, 17], 5, seed)).toEqual([3, 6, 10, 17, 24])
  })

  it('falls back to the seed step when the last gap is not positive', () => {
    expect(resizeBreakpoints([5, 10, 10], 4, seed)).toEqual([5, 10, 10, 15])
    expect(resizeBreakpoints([10, 20, 5], 4, seed)).toEqual([10, 20, 5, 10])
    expect(resizeBreakpoints([5, 10, 0], 4, seed)).toEqual([5, 10, 0, 5])
    expect(resizeBreakpoints([0], 2, seed)).toEqual([0, 5])
  })

  it('caps appended values at 200 and allows a repeated cap', () => {
    expect(resizeBreakpoints([190, 199], 3, seed)).toEqual([190, 199, 200])
    expect(resizeBreakpoints([190, 199], 4, seed)).toEqual([190, 199, 200, 200])
    expect(resizeBreakpoints([200], 2, seed)).toEqual([200, 200])
    expect(resizeBreakpoints([1e308], 2, seed)).toEqual([1e308, 200])
    expect(resizeBreakpoints([-200, -100], 4, seed)).toEqual([-200, -100, 0, 100])
  })

  it('uses the seed value when the seed gap is not a positive step', () => {
    expect(resizeBreakpoints([0], 2, { rings: 1, breakpoints: [7] })).toEqual([0, 7])
    expect(resizeBreakpoints([0], 2, { rings: 2, breakpoints: [5, 5] })).toEqual([0, 5])
    expect(resizeBreakpoints([0], 2, { rings: 1, breakpoints: [0] })).toEqual([0, 200])
  })

  it('does not throw for a negative ring count or an empty seed', () => {
    expect(resizeBreakpoints([5, 10], -1, seed)).toEqual([])
    expect(resizeBreakpoints([], 1, { rings: 1, breakpoints: [] })).toEqual([
      BULLSEYE_BREAKPOINT_MAX,
    ])
  })

  it('clamps a huge, non-finite, or fractional ring count', () => {
    const padded = resizeBreakpoints([5], 1e9, seed)
    expect(padded).toHaveLength(BULLSEYE_RING_MAX)
    expect(padded[0]).toBe(5)
    expect(resizeBreakpoints([5, 10, 15, 20], 3.7, seed)).toEqual([5, 10, 15])
    expect(resizeBreakpoints([5], Number.POSITIVE_INFINITY, seed)).toEqual([])
    expect(resizeBreakpoints([5], Number.NaN, seed)).toEqual([])
  })
})

describe('json catalog entries', () => {
  it('requires a schema on a json definition', () => {
    const missingSchema = {
      key: 'example.chart',
      group: 'example',
      field: 'chart',
      label: 'Chart',
      helpText: 'Example',
      envVar: 'EXAMPLE_CHART',
      valueKind: 'json' as const,
      defaultValue: { rings: 1, breakpoints: [1] },
    }
    // @ts-expect-error json settings require a Zod schema
    const checked: PlatformSettingDefinition = missingSchema
    expect(checked.valueKind).toBe('json')
  })

  it('keeps json defaults strict, short, and off the audit redaction list', () => {
    const sensitive = /password|token|secret/i
    const jsonDefs = PLATFORM_SETTING_DEFINITIONS.filter((def) => def.valueKind === 'json')
    expect(jsonDefs.length).toBeGreaterThan(0)
    for (const def of jsonDefs) {
      expect(def.schema).toBeDefined()
      expect(JSON.stringify(def.defaultValue).length).toBeLessThanOrEqual(1024)
      expect(sensitive.test(def.field)).toBe(false)
      expect(sensitive.test(def.key)).toBe(false)
      expect(def.schema.safeParse({ ...def.defaultValue, unexpected: true }).success).toBe(false)
    }
    const chart = PLATFORM_SETTING_BY_KEY.get('bullseye.defaultChart')
    expect(chart?.valueKind).toBe('json')
    if (chart?.valueKind === 'json') {
      expect(chart.defaultValue).toEqual(BULLSEYE_FALLBACK_CHART)
    }
  })
})
