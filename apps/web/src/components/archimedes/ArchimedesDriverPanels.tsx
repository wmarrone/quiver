import { pct } from '@/components/archimedes/format'
import { DriverPanel, MixDonut, MixLegend } from '@/components/vcp/vcpDriverVisuals'
import { cn } from '@quiver/core-ui/lib/utils'
import type { ArchimedesSimResult, ArchimedesSimulateResponse } from '@quiver/types'
import type { CSSProperties } from 'react'

type ScenarioEntry = {
  id: string
  name: string
  swatchClass?: string
  swatchStyle?: CSSProperties
  sim: ArchimedesSimResult
}

function fmtInt(v: number): string {
  return Math.round(v).toLocaleString()
}

function ScenarioSwatch({
  name,
  swatchClass,
  swatchStyle,
}: {
  name: string
  swatchClass?: string
  swatchStyle?: CSSProperties
}) {
  return (
    <span className="inline-flex max-w-full items-center gap-1 truncate text-[10px] font-medium">
      <span
        className={cn('size-1.5 shrink-0 rounded-full', swatchClass)}
        style={swatchStyle}
        aria-hidden
      />
      <span className="truncate">{name}</span>
    </span>
  )
}

export type ArchimedesDriverPanelsProps = {
  data: ArchimedesSimulateResponse
  horizonMonths: number
  mode?: 'calculator' | 'planner'
}

export function ArchimedesDriverPanels({
  data,
  horizonMonths,
  mode = 'calculator',
}: ArchimedesDriverPanelsProps) {
  const baselineName = mode === 'calculator' ? 'Baseline' : 'Current Numbers'
  const entries: ScenarioEntry[] = [
    {
      id: 'base',
      name: baselineName,
      swatchClass: 'bg-foreground',
      sim: data.base,
    },
  ]
  if (mode === 'planner') {
    entries.push({
      id: 'max',
      name: 'Max Utilization',
      swatchClass: 'bg-forest-600',
      sim: data.maxUtilization,
    })
  }
  for (const scn of data.scenarios) {
    entries.push({
      id: scn.id,
      name: scn.name,
      swatchStyle: { backgroundColor: scn.color },
      sim: scn.sim,
    })
  }

  const anyWaste = entries.some((e) => e.sim.wastedNow > 0.5)

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
      <DriverPanel title="New demand / mo (now)" alert={anyWaste}>
        <div className="flex flex-wrap gap-3">
          {entries.map((e) => {
            const total = e.sim.availNewResolved + e.sim.tpaNewResolved
            const privShare = total > 0 ? e.sim.availNewResolved / total : 1
            const waste = e.sim.wastedNow > 0.5
            return (
              <div
                key={`demand-${e.id}`}
                className={cn(
                  'flex min-w-28 flex-1 flex-col items-center gap-1.5 rounded-lg p-1.5',
                  waste && 'bg-destructive/5',
                )}
              >
                <ScenarioSwatch
                  name={e.name}
                  swatchClass={e.swatchClass}
                  swatchStyle={e.swatchStyle}
                />
                <MixDonut privateShare={privShare} centerLabel={pct(privShare)} size="md" />
                <MixLegend
                  privateLabel={`${fmtInt(e.sim.availNewResolved)} priv`}
                  tpaLabel={`${fmtInt(e.sim.tpaNewResolved)} TPA`}
                />
                {waste ? (
                  <span className="text-destructive text-[10px] tabular-nums">
                    {fmtInt(e.sim.wastedNow)} waste now
                  </span>
                ) : null}
              </div>
            )
          })}
        </div>
      </DriverPanel>

      <DriverPanel title="HAID units / yr">
        <p className="text-muted-foreground -mt-1 text-[10px]">Start → mo {horizonMonths}</p>
        <div className="flex flex-wrap gap-3">
          {entries.map((e) => {
            const startPriv = e.sim.haidPrivNow * 12
            const startTpa = e.sim.haidTpaNow * 12
            const endPriv = e.sim.haidPrivFinal * 12
            const endTpa = e.sim.haidTpaFinal * 12
            const startTotal = startPriv + startTpa
            const endTotal = endPriv + endTpa
            const privShare = endTotal > 0 ? endPriv / endTotal : 1
            return (
              <div
                key={`haid-${e.id}`}
                className="flex min-w-28 flex-1 flex-col items-center gap-1.5 p-1.5"
              >
                <ScenarioSwatch
                  name={e.name}
                  swatchClass={e.swatchClass}
                  swatchStyle={e.swatchStyle}
                />
                <MixDonut privateShare={privShare} centerLabel={pct(privShare)} size="md" />
                <div className="text-foreground text-xs font-semibold tabular-nums">
                  {fmtInt(startTotal)}
                  <span className="text-muted-foreground mx-0.5 font-normal">→</span>
                  {fmtInt(endTotal)}
                </div>
                <MixLegend
                  privateLabel={`${fmtInt(endPriv)} priv`}
                  tpaLabel={`${fmtInt(endTpa)} TPA`}
                />
              </div>
            )
          })}
        </div>
      </DriverPanel>

      <DriverPanel title="Revenue mix (now)">
        <div className="flex flex-wrap gap-3">
          {entries.map((e) => {
            const tpaRev = e.sim.tpaRevShareNow
            const privShare = 1 - tpaRev
            return (
              <div
                key={`rev-${e.id}`}
                className="flex min-w-28 flex-1 flex-col items-center gap-1.5 p-1.5"
              >
                <ScenarioSwatch
                  name={e.name}
                  swatchClass={e.swatchClass}
                  swatchStyle={e.swatchStyle}
                />
                <MixDonut privateShare={privShare} centerLabel={pct(privShare)} size="md" />
                <MixLegend
                  privateLabel={`${pct(privShare)} private`}
                  tpaLabel={`${pct(tpaRev)} TPA`}
                />
              </div>
            )
          })}
        </div>
      </DriverPanel>
    </div>
  )
}
