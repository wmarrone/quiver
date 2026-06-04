import {
  VCP_METRIC_FIELDS,
  type VcpActualsHorizon,
  type VcpCalculatorMetrics,
  type VcpCalculatorSnapshot,
  type VcpMetricTriple,
} from './metrics.js'

export function emptyVcpMetricTriple(): VcpMetricTriple {
  return { actual: null, projected: null, goal: null }
}

export function emptyVcpCalculatorMetrics(): VcpCalculatorMetrics {
  const metrics = {} as VcpCalculatorMetrics
  for (const field of VCP_METRIC_FIELDS) {
    metrics[field] = emptyVcpMetricTriple()
  }
  return metrics
}

export function emptyVcpCalculatorSnapshot(
  actualsHorizon: VcpActualsHorizon,
  computedAt: string = new Date().toISOString(),
): VcpCalculatorSnapshot {
  return {
    actualsHorizon,
    computedAt,
    metrics: emptyVcpCalculatorMetrics(),
    schemaVersion: 1,
  }
}
