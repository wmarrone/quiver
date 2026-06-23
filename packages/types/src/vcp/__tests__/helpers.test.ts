import { describe, expect, it } from 'vitest'
import { VCP_METRIC_DEFINITIONS, VCP_METRIC_DEFINITION_BY_FIELD } from '../definitions.js'
import {
  emptyVcpCalculatorMetrics,
  emptyVcpCalculatorSnapshot,
  emptyVcpMetricTriple,
} from '../helpers.js'
import { VCP_ACTUALS_HORIZONS, VCP_METRIC_FIELDS } from '../metrics.js'

describe('VCP metric registry', () => {
  it('defines exactly 20 metrics', () => {
    expect(VCP_METRIC_FIELDS).toHaveLength(20)
    expect(VCP_METRIC_DEFINITIONS).toHaveLength(20)
  })

  it('maps every field to a definition with matching field key', () => {
    for (const field of VCP_METRIC_FIELDS) {
      expect(VCP_METRIC_DEFINITION_BY_FIELD[field].field).toBe(field)
    }
  })
})

describe('emptyVcpMetricTriple', () => {
  it('returns all null values', () => {
    expect(emptyVcpMetricTriple()).toEqual({
      actual: null,
      potential: null,
      goal: null,
    })
  })
})

describe('emptyVcpCalculatorMetrics', () => {
  it('initializes every field with an empty triple', () => {
    const metrics = emptyVcpCalculatorMetrics()
    expect(Object.keys(metrics)).toHaveLength(20)
    for (const field of VCP_METRIC_FIELDS) {
      expect(metrics[field]).toEqual(emptyVcpMetricTriple())
    }
  })
})

describe('emptyVcpCalculatorSnapshot', () => {
  it('returns a versioned snapshot with empty metrics', () => {
    const snapshot = emptyVcpCalculatorSnapshot('T12', '2026-06-04T00:00:00.000Z')
    expect(snapshot).toEqual({
      actualsHorizon: 'T12',
      computedAt: '2026-06-04T00:00:00.000Z',
      metrics: emptyVcpCalculatorMetrics(),
      schemaVersion: 2,
    })
  })

  it('supports all registered horizons', () => {
    for (const horizon of VCP_ACTUALS_HORIZONS) {
      expect(emptyVcpCalculatorSnapshot(horizon).actualsHorizon).toBe(horizon)
    }
  })
})
