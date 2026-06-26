import { formatVcpValue } from '@/components/vcp/vcpCalculatorConfig'
import { equilibriumRequiredFieldLabel } from '@/components/vcp/vcpEquilibriumHelpContent'
import { regimeLabel } from '@/components/vcp/vcpEquilibriumDisplay'
import { Alert, AlertDescription } from '@quiver/core-ui/components/ui/alert'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@quiver/core-ui/components/ui/collapsible'
import { cn } from '@quiver/core-ui/lib/utils'
import {
  computeVcpEquilibriumTrace,
  VCP_METRIC_DEFINITION_BY_FIELD,
  type EquilibriumParams,
  type VcpCalculatorMetrics,
  type VcpEquilibriumTrace,
  type VcpEquilibriumTraceRawInput,
  type VcpEquilibriumTraceStep,
  type VcpMetricField,
} from '@quiver/types'
import { ChevronDown } from 'lucide-react'
import { useMemo } from 'react'

const ENGINE_PARAM_ROWS: Array<{
  key: keyof EquilibriumParams
  symbol: string
  label: string
}> = [
  { key: 'availableNew', symbol: 'ν', label: 'Available new' },
  { key: 'capacity', symbol: 'κ', label: 'Capacity (hours)' },
  { key: 'timeNew', symbol: 'τ_N', label: 'Time new (hours)' },
  { key: 'timeExisting', symbol: 'τ_E', label: 'Time existing (hours)' },
  { key: 'conversionRate', symbol: 'ρ_N', label: 'Conversion rate' },
  { key: 'lossRate', symbol: 'ρ_E', label: 'Loss rate' },
  { key: 'rewardNew', symbol: 'r_N', label: 'Reward new' },
  { key: 'rewardExisting', symbol: 'r_E', label: 'Reward existing' },
]

function formatTraceValue(value: number | string | null): string {
  if (value === null) {
    return '—'
  }
  if (typeof value === 'string') {
    return value
  }
  return value.toLocaleString('en-US', { maximumFractionDigits: 6 })
}

function formatRawInputValue(field: VcpMetricField, value: number): string {
  return formatVcpValue(VCP_METRIC_DEFINITION_BY_FIELD[field].format, value)
}

function formatEngineParamValue(key: keyof EquilibriumParams, value: number): string {
  if (key === 'rewardNew' || key === 'rewardExisting') {
    return formatVcpValue('currency', value)
  }
  if (key === 'conversionRate' || key === 'lossRate') {
    return formatTraceValue(value)
  }
  return formatTraceValue(value)
}

function TraceStepsTable({
  steps,
  compact = false,
}: {
  steps: readonly VcpEquilibriumTraceStep[]
  compact?: boolean
}) {
  if (steps.length === 0) {
    return <p className="text-muted-foreground text-xs">No steps recorded.</p>
  }

  const cellPadding = compact ? 'px-2 py-1.5' : 'px-3 py-2'

  return (
    <div className="border-border overflow-hidden rounded-md border">
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="border-border bg-muted/40 border-b">
            <th className={`text-muted-foreground ${cellPadding} text-left font-medium`}>Step</th>
            <th className={`text-muted-foreground ${cellPadding} text-left font-medium`}>
              Expression
            </th>
            <th className={`text-muted-foreground ${cellPadding} text-right font-medium`}>Value</th>
          </tr>
        </thead>
        <tbody>
          {steps.map((step, index) => (
            <tr key={`${step.label}-${index}`} className="border-border border-b last:border-b-0">
              <td className={`${cellPadding} align-top font-medium`}>{step.label}</td>
              <td
                className={`text-muted-foreground ${cellPadding} align-top font-mono text-[11px] leading-relaxed`}
              >
                {step.expression}
              </td>
              <td className={`${cellPadding} text-right align-top font-semibold tabular-nums`}>
                {formatTraceValue(step.value)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function TraceStatusBanner({ trace }: { trace: VcpEquilibriumTrace }) {
  if (trace.status === 'ok') {
    return null
  }

  let message = ''
  if (trace.status === 'missing-inputs' && trace.missingFields != null) {
    message = `Missing inputs: ${trace.missingFields.map((field: VcpMetricField) => equilibriumRequiredFieldLabel(field)).join(', ')}`
  } else if (trace.status === 'invalid') {
    message = trace.errorMessage ?? 'Inputs could not be mapped to engine parameters.'
  } else if (trace.status === 'error') {
    message = trace.errorMessage ?? 'The equilibrium model could not be evaluated.'
  }

  return (
    <p className="text-xs leading-relaxed text-amber-950/80 dark:text-amber-100/80">{message}</p>
  )
}

type VcpEquilibriumDebugPanelProps = {
  metrics: VcpCalculatorMetrics
}

export function VcpEquilibriumDebugPanel({ metrics }: VcpEquilibriumDebugPanelProps) {
  const trace = useMemo(() => computeVcpEquilibriumTrace(metrics), [metrics])

  return (
    <div className="mx-auto w-full max-w-6xl">
      <Collapsible defaultOpen={false}>
        <Alert
          className={cn(
            'gap-0 border-amber-500/60 bg-amber-50/50 px-0 py-0 dark:border-amber-500/40 dark:bg-amber-950/20',
          )}
        >
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="flex w-full cursor-pointer items-center gap-2 px-4 py-3 text-left text-sm font-semibold text-amber-950 dark:text-amber-100"
              aria-label="Toggle equilibrium debug panel"
            >
              <ChevronDown className="in-data-[state=open]:rotate-180 size-4 shrink-0 transition-transform" />
              Equilibrium debug
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <AlertDescription className="space-y-4 border-t border-amber-500/30 px-4 py-3">
              <TraceStatusBanner trace={trace} />

              <section className="space-y-2">
                <h3 className="text-foreground text-xs font-semibold uppercase tracking-wide">
                  Engine inputs
                </h3>
                <div className="grid gap-3 lg:grid-cols-2">
                  <div className="border-border bg-background/70 overflow-hidden rounded-md border">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-border bg-muted/40 border-b">
                          <th className="text-muted-foreground px-3 py-2 text-left font-medium">
                            VCP field
                          </th>
                          <th className="text-muted-foreground px-3 py-2 text-right font-medium">
                            Actual
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {trace.rawInputs.map((input: VcpEquilibriumTraceRawInput) => (
                          <tr key={input.field} className="border-border border-b last:border-b-0">
                            <td className="px-3 py-2 font-medium">{input.label}</td>
                            <td className="px-3 py-2 text-right tabular-nums">
                              {formatRawInputValue(input.field, input.value)}
                            </td>
                          </tr>
                        ))}
                        {trace.rawInputs.length === 0 ? (
                          <tr>
                            <td colSpan={2} className="text-muted-foreground px-3 py-2">
                              No equilibrium inputs entered yet.
                            </td>
                          </tr>
                        ) : null}
                      </tbody>
                    </table>
                  </div>

                  <div className="border-border bg-background/70 overflow-hidden rounded-md border">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-border bg-muted/40 border-b">
                          <th className="text-muted-foreground px-3 py-2 text-left font-medium">
                            Symbol
                          </th>
                          <th className="text-muted-foreground px-3 py-2 text-left font-medium">
                            Param
                          </th>
                          <th className="text-muted-foreground px-3 py-2 text-right font-medium">
                            Value
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {trace.engineParams === null ? (
                          <tr>
                            <td colSpan={3} className="text-muted-foreground px-3 py-2">
                              Engine params not available.
                            </td>
                          </tr>
                        ) : (
                          ENGINE_PARAM_ROWS.map((row) => (
                            <tr key={row.key} className="border-border border-b last:border-b-0">
                              <td className="px-3 py-2 font-mono">{row.symbol}</td>
                              <td className="px-3 py-2">{row.label}</td>
                              <td className="px-3 py-2 text-right tabular-nums">
                                {formatEngineParamValue(row.key, trace.engineParams![row.key])}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>

              <section className="space-y-2">
                <h3 className="text-foreground text-xs font-semibold uppercase tracking-wide">
                  Calculations
                </h3>
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <p className="text-muted-foreground text-[11px] font-medium">Metric mapping</p>
                    <TraceStepsTable steps={trace.mappingSteps} compact />
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-muted-foreground text-[11px] font-medium">Engine</p>
                    <TraceStepsTable steps={trace.engineSteps} compact />
                  </div>
                </div>
              </section>

              <section className="space-y-2">
                <h3 className="text-foreground text-xs font-semibold uppercase tracking-wide">
                  Results
                </h3>
                {trace.engineResult === null && trace.projection === null ? (
                  <p className="text-muted-foreground text-xs">No results yet.</p>
                ) : (
                  <div className="grid gap-3 lg:grid-cols-2">
                    <div className="border-border bg-background/70 overflow-hidden rounded-md border">
                      <table className="w-full border-collapse text-xs">
                        <tbody>
                          {trace.engineResult !== null ? (
                            <>
                              <tr className="border-border border-b">
                                <td className="text-muted-foreground px-3 py-2 font-medium">
                                  Regime
                                </td>
                                <td className="px-3 py-2 text-right font-semibold tabular-nums">
                                  {regimeLabel(trace.engineResult.regime)}
                                </td>
                              </tr>
                              <tr className="border-border border-b">
                                <td className="text-muted-foreground px-3 py-2 font-medium">
                                  Critical threshold (ν̃)
                                </td>
                                <td className="px-3 py-2 text-right font-semibold tabular-nums">
                                  {formatTraceValue(trace.engineResult.criticalAvailableNew)}
                                </td>
                              </tr>
                              <tr>
                                <td className="text-muted-foreground px-3 py-2 font-medium">
                                  Monthly equilibrium (R*)
                                </td>
                                <td className="px-3 py-2 text-right font-semibold tabular-nums">
                                  {formatVcpValue('currency', trace.engineResult.reward)}
                                </td>
                              </tr>
                            </>
                          ) : null}
                        </tbody>
                      </table>
                    </div>
                    <TraceStepsTable steps={trace.projectionSteps} compact />
                  </div>
                )}
                {trace.projection !== null ? (
                  <div className="border-border bg-background/70 flex flex-wrap gap-x-6 gap-y-1 rounded-md border px-3 py-2 text-xs">
                    <span>
                      <span className="text-muted-foreground">Annual revenue: </span>
                      <span className="font-semibold tabular-nums">
                        {formatVcpValue('currency', trace.projection.annualRevenue)}
                      </span>
                    </span>
                    <span>
                      <span className="text-muted-foreground">Revenue / hour: </span>
                      <span className="font-semibold tabular-nums">
                        {trace.projection.revenuePerHour === null
                          ? '—'
                          : formatVcpValue('currency', trace.projection.revenuePerHour)}
                      </span>
                    </span>
                  </div>
                ) : null}
              </section>
            </AlertDescription>
          </CollapsibleContent>
        </Alert>
      </Collapsible>
    </div>
  )
}
