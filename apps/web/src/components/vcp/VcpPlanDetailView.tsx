import { ApiError } from '@quiver/api-client'
import { VcpPlanProjectionDashboard } from '@/components/vcp/VcpPlanProjectionDashboard'
import { VcpPlanStructureTree } from '@/components/vcp/VcpPlanStructureTree'
import {
  useVcpPlanDetailQuery,
  useVcpPlanMutations,
  useVcpPlanProjectQuery,
  useVcpPlanRevisionQuery,
} from '@/hooks/useVcpPlans'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@quiver/core-ui/components/ui/alert-dialog'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import { ToggleGroup, ToggleGroupItem } from '@quiver/core-ui/components/ui/toggle-group'
import { sliceProjectView } from '@/lib/vcp/sliceProjectView'
import {
  addPlanMonths,
  currentPlanMonth,
  formatPlanMonthLabel,
  monthKey,
  parseMonthKey,
  planMonthFromStartDate,
  startDateFromPlanMonth,
  VCP_PLAN_STATUS_TRANSITIONS,
  type VcpActualsHorizon,
  type VcpPlanProjectResponse,
  type VcpPlanStatus,
} from '@quiver/types'
import { Pencil, RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useArchimedesPlannerActuals } from '@/hooks/useArchimedesPlannerActuals'
import { useFeatureAccessQuery } from '@/hooks/useFeatureAccess'
import { useOpsScopePracticesQuery } from '@/hooks/useOpsScopePractices'
import { useSessionQuery } from '@/hooks/useSession'
import { canCreateVcpPlanFromActuals } from '@/lib/vcpPlanAccess'
import { vcpPlanKindLabel } from '@/lib/vcpPlanKind'
import { vcpPlansPaths } from '@/lib/vcpPlansPaths'

const PLAN_HORIZONS = [12, 24, 36, 60] as const
type PlanHorizon = (typeof PLAN_HORIZONS)[number]

function monthKeyFromStartDate(startDate: string | null | undefined): string | null {
  if (startDate == null) return null
  const month = planMonthFromStartDate(startDate)
  return month == null ? null : monthKey(month)
}

function planEndLabel(
  startDate: string | null | undefined,
  projectionMonths: 12 | 24 | 36 | 60,
): string | null {
  const start = startDate == null ? null : planMonthFromStartDate(startDate)
  if (start == null) return null
  return formatPlanMonthLabel(addPlanMonths(start, projectionMonths - 1))
}

function PlanStartMonthField({
  value,
  pending,
  editable,
  endLabel,
  onChange,
}: {
  value: string
  pending: boolean
  editable: boolean
  endLabel: string | null
  onChange: (next: string) => void
}) {
  return (
    <div className="mt-2 flex flex-wrap items-end gap-2">
      <div className="flex flex-col gap-1">
        <Label htmlFor="plan-start-month">Start month</Label>
        <Input
          id="plan-start-month"
          type="month"
          className="w-40"
          value={value}
          disabled={!editable || pending}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
      {endLabel != null ? (
        <p className="text-muted-foreground pb-2 text-xs">through {endLabel}</p>
      ) : null}
    </div>
  )
}

function nextStatuses(status: VcpPlanStatus): VcpPlanStatus[] {
  return [...VCP_PLAN_STATUS_TRANSITIONS[status]]
}

function projectionCoversSites(
  units: readonly { slug: string }[],
  projection: VcpPlanProjectResponse | null,
): boolean {
  if (units.length === 0) return true
  if (projection == null) return false
  const covered = new Set(projection.units.map((unit) => unit.unitSlug))
  return units.every((unit) => covered.has(unit.slug))
}

function ProjectionPending() {
  return (
    <div className="flex items-center gap-2 py-2">
      <Spinner className="size-4" />
      <span className="text-muted-foreground text-sm">Running projection…</span>
    </div>
  )
}

function ProjectionMissing() {
  return (
    <Alert>
      <AlertTitle>Plan could not be calculated</AlertTitle>
      <AlertDescription>
        The sites are saved, but this view has no series for them. That is a failed calculation, not
        a result of zero.
      </AlertDescription>
    </Alert>
  )
}

function mutationErrorText(err: unknown): string {
  if (err instanceof ApiError) return err.detail ?? err.message
  if (err instanceof Error) return err.message
  return 'Unexpected error'
}

export function VcpPlanDetailView() {
  const { slug, planSlug } = useParams<{ slug?: string; planSlug?: string }>()
  const planKey = planSlug ?? slug
  const { pathname } = useLocation()
  const { listPath } = vcpPlansPaths(pathname)
  const detailQuery = useVcpPlanDetailQuery(planKey)
  const mutations = useVcpPlanMutations(planKey)
  const featureAccess = useFeatureAccessQuery()
  const session = useSessionQuery()
  const opsScope = useOpsScopePracticesQuery()
  const canReadTrailingActuals = canCreateVcpPlanFromActuals({
    features: featureAccess.data,
    nonclinicalScopeKind: session.data?.principal.nonclinicalScopeKind,
    operationalScopeOrgCount: opsScope.data?.operationalScopeOrgCount,
    opsScopeReady: opsScope.isSuccess,
  })
  const canRefreshFromActuals = canReadTrailingActuals
  const navigate = useNavigate()
  const plan = detailQuery.data
  const [horizonOverride, setHorizonOverride] = useState<PlanHorizon | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [refreshOpen, setRefreshOpen] = useState(false)
  const [activateOpen, setActivateOpen] = useState(false)
  const [refreshHorizon, setRefreshHorizon] = useState<VcpActualsHorizon>('T12')
  const horizon: PlanHorizon = horizonOverride ?? plan?.projectionMonths ?? 36
  const isFrozenStatus = plan?.status === 'active' || plan?.status === 'closed'
  const hasDraft = plan?.draftRevisionNumber != null
  const showRefresh = plan?.kind === 'planner' && canRefreshFromActuals && !isFrozenStatus
  const trailingActualsQuery = useArchimedesPlannerActuals(
    plan?.kind === 'planner' && canReadTrailingActuals,
  )

  const projectQuery = useVcpPlanProjectQuery(planKey, {
    updatedAt: plan?.updatedAt,
    unitCount: plan?.units.length ?? 0,
    months: isFrozenStatus && !hasDraft ? undefined : horizon,
    enabled: !isFrozenStatus || hasDraft,
  })
  const revisionQuery = useVcpPlanRevisionQuery(
    planKey,
    isFrozenStatus ? (plan?.publishedRevisionNumber ?? null) : null,
  )
  const [startMonthDraft, setStartMonthDraft] = useState(
    () => monthKeyFromStartDate(plan?.startDate) ?? monthKey(currentPlanMonth()),
  )
  useEffect(() => {
    const stored = monthKeyFromStartDate(plan?.startDate)
    if (stored != null) setStartMonthDraft(stored)
  }, [plan?.startDate])

  if (detailQuery.isLoading) {
    return (
      <div className="flex items-center gap-2 py-20">
        <Spinner className="size-5" />
        <span className="text-muted-foreground text-sm">Loading plan…</span>
      </div>
    )
  }

  if (detailQuery.isError || plan == null) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Plan not found</AlertTitle>
        <AlertDescription>
          {detailQuery.error instanceof Error
            ? detailQuery.error.message
            : 'This plan may have been deleted.'}
        </AlertDescription>
      </Alert>
    )
  }

  const scorecardQuery = isFrozenStatus ? revisionQuery : projectQuery
  const publishedProjection = revisionQuery.data ?? null
  const liveProjection = projectQuery.data ?? null
  const scorecardProjection =
    isFrozenStatus && publishedProjection != null
      ? sliceProjectView(publishedProjection, horizon)
      : (liveProjection ?? null)
  const breakoutProjection = hasDraft ? liveProjection : scorecardProjection
  const needsStartMonth =
    plan.startDate == null ||
    liveProjection?.needsStartMonth === true ||
    publishedProjection?.needsStartMonth === true
  const isVirtualPlan =
    plan.kind === 'calculator' ||
    plan.units.every(
      (u) =>
        u.locationId == null &&
        u.unattributed !== true &&
        u.operatingUnitId == null &&
        u.targetOrgId == null,
    )
  const departedUnitSlugs = (() => {
    const slugs = new Set<string>()
    if (plan.kind !== 'calculator') {
      for (const u of plan.units) {
        if (u.scopeKey == null && u.unattributed !== true) slugs.add(u.slug)
      }
    }
    if (isFrozenStatus && publishedProjection != null) {
      const live = new Set(plan.units.map((u) => u.slug))
      for (const u of publishedProjection.units) {
        if (!live.has(u.unitSlug)) slugs.add(u.unitSlug)
      }
    }
    return slugs
  })()
  const scorecardFetching = scorecardQuery.isFetching
  const projection = scorecardProjection
  const breakoutQuery = hasDraft ? projectQuery : scorecardQuery
  const scorecardHasSeries = projectionCoversSites(plan.units, projection)
  const breakoutHasSeries = projectionCoversSites(plan.units, breakoutProjection)

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="text-muted-foreground mb-1 text-sm">
            <Link to={listPath} className="hover:underline">
              Plans
            </Link>
            <span className="mx-1.5">/</span>
            <span>{plan.name}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <PlanNameEditor
              name={plan.name}
              pending={mutations.patchPlan.isPending}
              onSave={async (name) => {
                await mutations.patchPlan.mutateAsync({ name })
              }}
            />
            <Badge variant="secondary">{plan.status.replace('_', ' ')}</Badge>
            <Badge variant={plan.kind === 'planner' ? 'default' : 'outline'}>
              {vcpPlanKindLabel(plan.kind)}
            </Badge>
          </div>
          <p className="text-muted-foreground mt-1 text-sm">
            {plan.units.length} site{plan.units.length === 1 ? '' : 's'}
            {plan.groups.length > 0
              ? ` · ${plan.groups.length} group${plan.groups.length === 1 ? '' : 's'}`
              : null}
          </p>
          <PlanStartMonthField
            value={startMonthDraft}
            pending={mutations.patchPlan.isPending}
            editable={!isFrozenStatus || hasDraft}
            endLabel={planEndLabel(plan.startDate, plan.projectionMonths)}
            onChange={(next) => {
              setStartMonthDraft(next)
              const parsed = parseMonthKey(next)
              if (parsed == null) return
              const startDate = startDateFromPlanMonth(parsed)
              if (startDate === plan.startDate) return
              void mutations.patchPlan.mutateAsync({ startDate })
            }}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {showRefresh ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={mutations.refreshFromActuals.isPending}
              onClick={() => setRefreshOpen(true)}
            >
              <RefreshCw className="size-3.5" />
              Refresh from actuals
            </Button>
          ) : null}
          {nextStatuses(plan.status).map((s) => (
            <Button
              key={s}
              type="button"
              size="sm"
              variant={s === 'approved' || s === 'active' ? 'default' : 'outline'}
              disabled={mutations.setStatus.isPending}
              onClick={() => {
                if (s === 'active') {
                  setActivateOpen(true)
                  return
                }
                void mutations.setStatus.mutateAsync({ status: s })
              }}
            >
              Mark {s.replace('_', ' ')}
            </Button>
          ))}
          {plan.status === 'active' && plan.draftRevisionNumber == null ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={mutations.startRevision.isPending}
              onClick={() => void mutations.startRevision.mutateAsync()}
            >
              Amend
            </Button>
          ) : null}
          {plan.draftRevisionNumber != null ? (
            <>
              <Button
                type="button"
                size="sm"
                disabled={mutations.publishRevision.isPending}
                onClick={() => void mutations.publishRevision.mutateAsync()}
              >
                Publish revision
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={mutations.discardDraftRevision.isPending}
                onClick={() => void mutations.discardDraftRevision.mutateAsync()}
              >
                Discard draft
              </Button>
            </>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="text-destructive"
            disabled={mutations.deletePlan.isPending}
            onClick={() => setDeleteOpen(true)}
          >
            Delete
          </Button>
        </div>
      </header>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {plan.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes the plan and its structure. This cannot be undone from the
              UI.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={mutations.deletePlan.isPending}>Cancel</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              disabled={mutations.deletePlan.isPending}
              onClick={() => {
                void mutations.deletePlan.mutateAsync().then(() => navigate(listPath))
              }}
            >
              {mutations.deletePlan.isPending ? 'Deleting…' : 'Delete plan'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={refreshOpen} onOpenChange={setRefreshOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Refresh from clinic actuals?</AlertDialogTitle>
            <AlertDialogDescription>
              Overwrites each bound site&apos;s baseline model from the current breakout. Author
              scenarios stay; Max utilization hours follow the new available hours. This does not
              add or remove sites — use Breakout for structure changes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex flex-col gap-1.5 py-1">
            <span className="text-sm font-medium">Actuals horizon</span>
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              value={refreshHorizon}
              onValueChange={(v) => {
                if (v === 'T3' || v === 'T12') setRefreshHorizon(v)
              }}
              aria-label="Actuals horizon for refresh"
            >
              <ToggleGroupItem value="T3">T3</ToggleGroupItem>
              <ToggleGroupItem value="T12">T12</ToggleGroupItem>
            </ToggleGroup>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={mutations.refreshFromActuals.isPending}>
              Cancel
            </AlertDialogCancel>
            <Button
              type="button"
              disabled={mutations.refreshFromActuals.isPending}
              onClick={() => {
                void mutations.refreshFromActuals
                  .mutateAsync({ actualsHorizon: refreshHorizon })
                  .then(() => setRefreshOpen(false))
              }}
            >
              {mutations.refreshFromActuals.isPending ? 'Refreshing…' : 'Refresh baselines'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={activateOpen} onOpenChange={setActivateOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Activate this plan?</AlertDialogTitle>
            <AlertDialogDescription>
              Activation freezes the current month-by-month series as revision 1. That freeze is
              what later scorecards compare against. Start month and horizon cannot change after
              this unless you amend.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={mutations.setStatus.isPending}>Cancel</AlertDialogCancel>
            <Button
              type="button"
              disabled={mutations.setStatus.isPending}
              onClick={() => {
                void mutations.setStatus.mutateAsync({ status: 'active' }).then(() => {
                  setActivateOpen(false)
                })
              }}
            >
              {mutations.setStatus.isPending ? 'Activating…' : 'Activate and freeze'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {plan.draftRevisionNumber != null ? (
        <Alert>
          <AlertTitle>Draft revision {plan.draftRevisionNumber} is open</AlertTitle>
          <AlertDescription>
            The published revision still scores. Publish to cut a new freeze from this month
            forward, or discard to keep scoring on revision {plan.publishedRevisionNumber}.
          </AlertDescription>
        </Alert>
      ) : null}

      {isFrozenStatus && plan.draftRevisionNumber == null ? (
        <p className="text-muted-foreground text-sm">
          Frozen as revision {plan.publishedRevisionNumber}. Use Amend to unlock the working model
          and structure.
        </p>
      ) : null}

      {isVirtualPlan ? (
        <p className="text-muted-foreground text-sm">
          This is a virtual plan. Later tracking cannot attach clinic actuals to unbound sites.
        </p>
      ) : null}

      {needsStartMonth && !isFrozenStatus ? (
        <Alert>
          <AlertTitle>Start month required</AlertTitle>
          <AlertDescription>
            This plan has no valid start month, so the projection cannot be anchored. Set the start
            month above to continue.
          </AlertDescription>
        </Alert>
      ) : null}

      {mutations.setStatus.isError ||
      mutations.patchPlan.isError ||
      mutations.refreshFromActuals.isError ||
      mutations.createUnit.isError ||
      mutations.patchUnit.isError ||
      mutations.createGroup.isError ||
      mutations.startRevision.isError ||
      mutations.publishRevision.isError ||
      mutations.discardDraftRevision.isError ||
      scorecardQuery.isError ||
      breakoutQuery.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Action failed</AlertTitle>
          <AlertDescription>
            {mutationErrorText(
              mutations.setStatus.error ??
                mutations.patchPlan.error ??
                mutations.refreshFromActuals.error ??
                mutations.createUnit.error ??
                mutations.patchUnit.error ??
                mutations.createGroup.error ??
                mutations.startRevision.error ??
                mutations.publishRevision.error ??
                mutations.discardDraftRevision.error ??
                scorecardQuery.error ??
                breakoutQuery.error,
            )}
          </AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <CardTitle className="text-base">Projection</CardTitle>
          <div className="flex items-center gap-2">
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              value={String(horizon)}
              onValueChange={(v) => {
                const n = Number.parseInt(v, 10)
                if (n === 12 || n === 24 || n === 36 || n === 60) setHorizonOverride(n)
              }}
              aria-label="Projection horizon"
            >
              {PLAN_HORIZONS.map((m) => (
                <ToggleGroupItem key={m} value={String(m)}>
                  {m} mo
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            {scorecardFetching ? <Spinner className="size-4" /> : null}
          </div>
        </CardHeader>
        <CardContent>
          {plan.units.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              Add sites in Breakout to see plan and group projections.
            </p>
          ) : !scorecardHasSeries && scorecardQuery.isFetching ? (
            <ProjectionPending />
          ) : !scorecardHasSeries ? (
            <ProjectionMissing />
          ) : projection != null ? (
            <VcpPlanProjectionDashboard
              plan={plan}
              projection={projection}
              departedUnitSlugs={departedUnitSlugs}
              trailingActuals={trailingActualsQuery.isSuccess ? trailingActualsQuery.data : null}
            />
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Breakout</CardTitle>
          {plan.kind === 'planner' ? (
            <p className="text-muted-foreground text-sm">
              Group totals sum child site projections. Parent rows in the live actuals tree each ran
              their own model; saved plans roll up from sites instead. Saved sites match this
              organization’s operational portfolio (the practices IWMS would list from here).
              Practices that appear in the live actuals tree but are outside that portfolio are
              omitted.
            </p>
          ) : null}
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {plan.units.length > 0 && !breakoutHasSeries && breakoutQuery.isFetching ? (
            <ProjectionPending />
          ) : plan.units.length > 0 && !breakoutHasSeries ? (
            <ProjectionMissing />
          ) : null}
          <VcpPlanStructureTree
            plan={plan}
            projection={breakoutHasSeries ? breakoutProjection : null}
            hideMetrics={!breakoutHasSeries}
            departedUnitSlugs={departedUnitSlugs}
            onCreateGroup={(body) => mutations.createGroup.mutateAsync(body)}
            onCreateUnit={(body) => mutations.createUnit.mutateAsync(body)}
            onPatchUnit={(unitSlug, body) => mutations.patchUnit.mutateAsync({ unitSlug, body })}
            onDeleteGroup={(groupSlug) => mutations.deleteGroup.mutateAsync(groupSlug)}
            onDeleteUnit={(unitSlug) => void mutations.deleteUnit.mutateAsync(unitSlug)}
            onRefreshFromActuals={
              showRefresh
                ? () => mutations.refreshFromActuals.mutateAsync({ actualsHorizon: refreshHorizon })
                : undefined
            }
            refreshPending={mutations.refreshFromActuals.isPending}
            createGroupPending={mutations.createGroup.isPending}
            createUnitPending={mutations.createUnit.isPending}
            patchUnitPending={mutations.patchUnit.isPending}
            deletePending={mutations.deleteGroup.isPending || mutations.deleteUnit.isPending}
          />
        </CardContent>
      </Card>
    </div>
  )
}

function PlanNameEditor({
  name,
  pending,
  onSave,
}: {
  name: string
  pending: boolean
  onSave: (name: string) => Promise<void>
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(name)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!editing) setDraft(name)
  }, [name, editing])

  useEffect(() => {
    if (editing) inputRef.current?.focus()
  }, [editing])

  const commit = async () => {
    const next = draft.trim()
    if (next.length === 0 || next === name) {
      setDraft(name)
      setEditing(false)
      return
    }
    await onSave(next)
    setEditing(false)
  }

  if (editing) {
    return (
      <Input
        ref={inputRef}
        value={draft}
        disabled={pending}
        aria-label="Plan name"
        className="h-9 max-w-md text-2xl font-semibold tracking-tight"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            void commit()
          }
          if (e.key === 'Escape') {
            e.preventDefault()
            setDraft(name)
            setEditing(false)
          }
        }}
      />
    )
  }

  return (
    <div className="flex min-w-0 items-center gap-1">
      <h1 className="text-2xl font-semibold tracking-tight">{name}</h1>
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        aria-label="Edit plan name"
        title="Edit plan name"
        onClick={() => setEditing(true)}
      >
        <Pencil />
      </Button>
    </div>
  )
}
