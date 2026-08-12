import { VcpCalculatorGrid } from '@/components/vcp/VcpCalculatorGrid'
import { VcpHoursAvailableTrendDialog } from '@/components/vcp/VcpHoursAvailableTrendDialog'
import { VcpNewPatientTrendDialog } from '@/components/vcp/VcpNewPatientTrendDialog'
import { VcpRepurchaseTrendDialog } from '@/components/vcp/VcpRepurchaseTrendDialog'
import { VcpRevenueTrendDialog } from '@/components/vcp/VcpRevenueTrendDialog'
import { VcpActiveDatabaseDeclineTrendDialog } from '@/components/vcp/VcpActiveDatabaseDeclineTrendDialog'
import { VcpActiveDatabaseTrendDialog } from '@/components/vcp/VcpActiveDatabaseTrendDialog'
import { VcpEquilibriumHelpPanel } from '@/components/vcp/VcpEquilibriumHelpPanel'
import { VcpEquilibriumSummaryCard } from '@/components/vcp/VcpEquilibriumSummaryCard'
import { VcpMetricDataHelpDialog } from '@/components/vcp/VcpMetricDataHelpDialog'
import { horizonLabel, mergePlannerActualsIntoMetrics } from '@/components/vcp/vcpPlannerMetrics'
import { VCP_TOOLTIP_DELAY_MS } from '@/components/vcp/vcpCalculatorConfig'
import { useLocationTagsList } from '@/hooks/useLocationTags'
import { useLocationsList } from '@/hooks/useLocations'
import { useOperatingUnitsList } from '@/hooks/useOperatingUnits'
import { useSessionQuery } from '@/hooks/useSession'
import { useVcpPlannerActualsQuery } from '@/hooks/useVcpPlannerActuals'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { TooltipProvider } from '@quiver/core-ui/components/ui/tooltip'
import { cn } from '@quiver/core-ui/lib/utils'
import {
  emptyVcpCalculatorMetrics,
  isVcpPlannerUserEditableActualField,
  VCP_ACTUALS_HORIZONS,
  type VcpActualsHorizon,
  type VcpCalculatorMetrics,
  type VcpMetricField,
  type VcpPlannerActualsQuery,
} from '@quiver/types'
import { useCallback, useMemo, useState } from 'react'

const REVENUE_LABEL_OVERRIDES = { revenue: 'REVENUE' } as const

type PlannerScopeKind = 'practice' | 'operating_unit' | 'location' | 'tag'

const UNATTRIBUTED_LOCATION_ID = 0

/** Honesty disclosures for the active planner scope (unit-tested). */
export function plannerScopeDisclosures(opts: {
  scopeKind: PlannerScopeKind
  scopeReady: boolean
  excludesUnattributed?: boolean
}): string[] {
  if (!opts.scopeReady) return []
  const lines: string[] = []
  if (opts.scopeKind === 'tag') {
    lines.push(
      'Tag rollups may overlap and do not reconcile to the practice total.',
    )
  }
  if (opts.excludesUnattributed) {
    lines.push('Unattributed activity is excluded from this rollup.')
  }
  return lines
}

export function VcpPlannerView({ legacy = false }: { legacy?: boolean }) {
  const [horizon, setHorizon] = useState<VcpActualsHorizon>('T12')
  const [scopeKind, setScopeKind] = useState<PlannerScopeKind>('practice')
  const [operatingUnitSlug, setOperatingUnitSlug] = useState<string>('')
  const [locationId, setLocationId] = useState<string>('')
  const [tagSlug, setTagSlug] = useState<string>('')
  const [metrics, setMetrics] = useState<VcpCalculatorMetrics>(emptyVcpCalculatorMetrics)
  const [activeDatabaseTrendOpen, setActiveDatabaseTrendOpen] = useState(false)
  const [activeDatabaseDeclineTrendOpen, setActiveDatabaseDeclineTrendOpen] = useState(false)
  const [hoursAvailableTrendOpen, setHoursAvailableTrendOpen] = useState(false)
  const [revenueTrendOpen, setRevenueTrendOpen] = useState(false)
  const [newPatientTrendOpen, setNewPatientTrendOpen] = useState(false)
  const [repurchaseTrendOpen, setRepurchaseTrendOpen] = useState(false)

  const { data: session } = useSessionQuery()
  const unitScoped = session?.principal.nonclinicalScopeKind === 'units'
  const grantedSlugs = session?.principal.operatingUnitSlugs ?? []

  const { data: operatingUnits = [] } = useOperatingUnitsList({})
  const { data: locations = [] } = useLocationsList({ includeDeactivated: false })
  const { data: tags = [] } = useLocationTagsList({})

  const visibleUnits = unitScoped
    ? operatingUnits.filter((u) => grantedSlugs.includes(u.slug))
    : operatingUnits

  const scopeReady =
    scopeKind === 'practice' ||
    (scopeKind === 'operating_unit' && operatingUnitSlug.length > 0) ||
    (scopeKind === 'location' && locationId.length > 0) ||
    (scopeKind === 'tag' && tagSlug.length > 0)

  const actualsQuery = useMemo((): VcpPlannerActualsQuery => {
    const q: VcpPlannerActualsQuery = { horizon }
    if (scopeKind === 'operating_unit' && operatingUnitSlug.length > 0) {
      q.operatingUnitSlug = operatingUnitSlug
    } else if (scopeKind === 'location' && locationId.length > 0) {
      q.locationId = Number.parseInt(locationId, 10)
    } else if (scopeKind === 'tag' && tagSlug.length > 0) {
      q.tagSlug = tagSlug
    }
    return q
  }, [horizon, locationId, operatingUnitSlug, scopeKind, tagSlug])

  const { data: actuals, isLoading, isError, error } = useVcpPlannerActualsQuery(actualsQuery, {
    enabled: scopeReady,
  })

  const mergedMetrics = useMemo(
    () => mergePlannerActualsIntoMetrics(metrics, actuals),
    [actuals, metrics],
  )

  const displayMetrics = mergedMetrics

  const onMetricChange = useCallback(
    (field: VcpMetricField, kind: 'actual' | 'goal', value: number | null) => {
      if (kind === 'actual' && !isVcpPlannerUserEditableActualField(field, actuals)) {
        return
      }
      setMetrics((prev) => ({
        ...prev,
        [field]: { ...prev[field], [kind]: value },
      }))
    },
    [actuals],
  )

  const onScopeKindChange = (next: PlannerScopeKind) => {
    setScopeKind(next)
    setOperatingUnitSlug('')
    setLocationId('')
    setTagSlug('')
  }

  return (
    <TooltipProvider delayDuration={VCP_TOOLTIP_DELAY_MS}>
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">
                {legacy ? 'VCP Planner (Legacy)' : 'VCP Planner'}
              </h1>
              <VcpMetricDataHelpDialog actuals={actuals ?? null} />
              <VcpEquilibriumHelpPanel
                metrics={mergedMetrics}
                variant="planner"
                horizon={horizon}
              />
            </div>
            <p className="text-muted-foreground mt-1 text-sm">
              The equilibrium model estimates best-case revenue for the selected T3/T12 window from
              org-hydrated levers. When org data is unavailable for an equilibrium input, you can
              type a planning assumption on that card. Goals are optional session-only targets until
              plan persistence ships.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground text-sm">Scope</span>
              <Select
                value={scopeKind}
                onValueChange={(v) => onScopeKindChange(v as PlannerScopeKind)}
              >
                <SelectTrigger size="sm" className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {unitScoped ? (
                    <SelectItem value="practice">Granted units</SelectItem>
                  ) : (
                    <SelectItem value="practice">Practice</SelectItem>
                  )}
                  <SelectItem value="operating_unit">Operating unit</SelectItem>
                  <SelectItem value="location">Location</SelectItem>
                  <SelectItem value="tag">Tag</SelectItem>
                </SelectContent>
              </Select>
              {scopeKind === 'operating_unit' ? (
                <Select value={operatingUnitSlug || undefined} onValueChange={setOperatingUnitSlug}>
                  <SelectTrigger size="sm" className="w-56">
                    <SelectValue placeholder="Select unit" />
                  </SelectTrigger>
                  <SelectContent>
                    {visibleUnits.map((ou) => (
                      <SelectItem key={ou.slug} value={ou.slug}>
                        {ou.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}
              {scopeKind === 'location' ? (
                <Select value={locationId || undefined} onValueChange={setLocationId}>
                  <SelectTrigger size="sm" className="w-56">
                    <SelectValue placeholder="Select location" />
                  </SelectTrigger>
                  <SelectContent>
                    {unitScoped ? null : (
                      <SelectItem value={String(UNATTRIBUTED_LOCATION_ID)}>Unattributed</SelectItem>
                    )}
                    {locations.map((loc) => (
                      <SelectItem key={loc.id} value={String(loc.id)}>
                        {loc.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}
              {scopeKind === 'tag' ? (
                <Select value={tagSlug || undefined} onValueChange={setTagSlug}>
                  <SelectTrigger size="sm" className="w-56">
                    <SelectValue placeholder="Select tag" />
                  </SelectTrigger>
                  <SelectContent>
                    {tags.map((tag) => (
                      <SelectItem key={tag.slug} value={tag.slug}>
                        {tag.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}
            </div>
            {!scopeReady ? (
              <p className="text-muted-foreground mt-1 text-sm">
                {scopeKind === 'operating_unit'
                  ? 'Select an operating unit to load actuals.'
                  : scopeKind === 'location'
                    ? 'Select a location to load actuals.'
                    : 'Select a tag to load actuals.'}
              </p>
            ) : (
              <div className="text-muted-foreground mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                {isLoading ? (
                  <span>Loading actuals…</span>
                ) : actuals != null ? (
                  <>
                    <span>
                      Period: {actuals.periodStart} – {actuals.periodEnd}
                    </span>
                    {actuals.practiceOrgCount > 1 ? (
                      <span>Rolled up across {actuals.practiceOrgCount} practices</span>
                    ) : null}
                  </>
                ) : null}
              </div>
            )}
            {plannerScopeDisclosures({
              scopeKind,
              scopeReady,
              excludesUnattributed: actuals?.scope?.excludesUnattributed,
            }).map((line) => (
              <p key={line} className="text-muted-foreground mt-1 text-sm">
                {line}
              </p>
            ))}
          </div>
          <div className="flex shrink-0 flex-col items-stretch gap-2 sm:items-end">
            <VcpEquilibriumSummaryCard
              metrics={mergedMetrics}
              variant="planner"
              horizon={horizon}
            />
            <div className="flex flex-wrap items-center justify-end gap-2">
              {VCP_ACTUALS_HORIZONS.map((h) => (
                <Button
                  key={h}
                  type="button"
                  size="sm"
                  variant={horizon === h ? 'default' : 'outline'}
                  onClick={() => setHorizon(h)}
                >
                  {horizonLabel(h)}
                </Button>
              ))}
            </div>
          </div>
        </div>

        {isError ? (
          <Alert variant="destructive">
            <AlertTitle>Unable to load planner actuals</AlertTitle>
            <AlertDescription>
              {error instanceof Error ? error.message : 'An unexpected error occurred.'}
            </AlertDescription>
          </Alert>
        ) : null}

        <div className={cn(isLoading && 'opacity-70')}>
          <VcpCalculatorGrid
            metrics={displayMetrics}
            labelOverrides={REVENUE_LABEL_OVERRIDES}
            variant="planner"
            actuals={actuals ?? null}
            onActiveDatabaseTrendOpen={() => setActiveDatabaseTrendOpen(true)}
            onActiveDatabaseDeclineTrendOpen={() => setActiveDatabaseDeclineTrendOpen(true)}
            onHoursAvailableTrendOpen={() => setHoursAvailableTrendOpen(true)}
            onRevenueTrendOpen={() => setRevenueTrendOpen(true)}
            onNewPatientTrendOpen={() => setNewPatientTrendOpen(true)}
            onRepurchaseTrendOpen={() => setRepurchaseTrendOpen(true)}
            onMetricChange={onMetricChange}
          />
        </div>

        {actuals?.revenueMonthlySeries != null ? (
          <VcpRevenueTrendDialog
            open={revenueTrendOpen}
            onOpenChange={setRevenueTrendOpen}
            horizon={actuals.horizon}
            periodStart={actuals.periodStart}
            periodEnd={actuals.periodEnd}
            series={actuals.revenueMonthlySeries}
            practiceOrgCount={actuals.practiceOrgCount}
          />
        ) : null}

        {actuals?.activeDatabaseMonthlySeries != null ? (
          <VcpActiveDatabaseTrendDialog
            open={activeDatabaseTrendOpen}
            onOpenChange={setActiveDatabaseTrendOpen}
            horizon={actuals.horizon}
            periodStart={actuals.periodStart}
            periodEnd={actuals.periodEnd}
            series={actuals.activeDatabaseMonthlySeries}
            practiceOrgCount={actuals.practiceOrgCount}
          />
        ) : null}

        {actuals?.activeDatabaseDeclineMonthlySeries != null ? (
          <VcpActiveDatabaseDeclineTrendDialog
            open={activeDatabaseDeclineTrendOpen}
            onOpenChange={setActiveDatabaseDeclineTrendOpen}
            horizon={actuals.horizon}
            periodStart={actuals.periodStart}
            periodEnd={actuals.periodEnd}
            series={actuals.activeDatabaseDeclineMonthlySeries}
            practiceOrgCount={actuals.practiceOrgCount}
          />
        ) : null}

        {actuals?.hoursAvailableMonthlySeries != null ? (
          <VcpHoursAvailableTrendDialog
            open={hoursAvailableTrendOpen}
            onOpenChange={setHoursAvailableTrendOpen}
            horizon={actuals.horizon}
            periodStart={actuals.periodStart}
            periodEnd={actuals.periodEnd}
            series={actuals.hoursAvailableMonthlySeries}
            usedSeries={actuals.usedProviderHoursMonthlySeries}
            practiceOrgCount={actuals.practiceOrgCount}
          />
        ) : null}

        {actuals?.newPatientChannelMonthlySeries != null ? (
          <VcpNewPatientTrendDialog
            open={newPatientTrendOpen}
            onOpenChange={setNewPatientTrendOpen}
            horizon={actuals.horizon}
            periodStart={actuals.periodStart}
            periodEnd={actuals.periodEnd}
            series={actuals.newPatientChannelMonthlySeries}
            practiceOrgCount={actuals.practiceOrgCount}
          />
        ) : null}

        {actuals?.facts.repurchaseCohortMonthlySeries != null ? (
          <VcpRepurchaseTrendDialog
            open={repurchaseTrendOpen}
            onOpenChange={setRepurchaseTrendOpen}
            horizon={actuals.horizon}
            periodStart={actuals.periodStart}
            periodEnd={actuals.periodEnd}
            series={actuals.facts.repurchaseCohortMonthlySeries}
            practiceOrgCount={actuals.practiceOrgCount}
          />
        ) : null}
      </div>
    </TooltipProvider>
  )
}
