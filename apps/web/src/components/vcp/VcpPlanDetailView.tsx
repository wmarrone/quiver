import { ApiError } from '@quiver/api-client'
import { VcpPlanProjectionDashboard } from '@/components/vcp/VcpPlanProjectionDashboard'
import { VcpPlanStructureTree } from '@/components/vcp/VcpPlanStructureTree'
import {
  useVcpPlanDetailQuery,
  useVcpPlanMutations,
  useVcpPlanProjectQuery,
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
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import { ToggleGroup, ToggleGroupItem } from '@quiver/core-ui/components/ui/toggle-group'
import { VCP_PLAN_STATUS_TRANSITIONS, type VcpActualsHorizon, type VcpPlanStatus } from '@quiver/types'
import { Pencil, RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useFeatureAccessQuery } from '@/hooks/useFeatureAccess'
import { useOpsScopePracticesQuery } from '@/hooks/useOpsScopePractices'
import { useSessionQuery } from '@/hooks/useSession'
import { canCreateVcpPlanFromActuals } from '@/lib/vcpPlanAccess'
import { vcpPlanKindLabel } from '@/lib/vcpPlanKind'
import { vcpPlansPaths } from '@/lib/vcpPlansPaths'

const PLAN_HORIZONS = [12, 24, 36, 60] as const
type PlanHorizon = (typeof PLAN_HORIZONS)[number]

function nextStatuses(status: VcpPlanStatus): VcpPlanStatus[] {
  return [...VCP_PLAN_STATUS_TRANSITIONS[status]]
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
  const canRefreshFromActuals = canCreateVcpPlanFromActuals({
    features: featureAccess.data,
    nonclinicalScopeKind: session.data?.principal.nonclinicalScopeKind,
    operationalScopeOrgCount: opsScope.data?.operationalScopeOrgCount,
    opsScopeReady: opsScope.isSuccess,
  })
  const navigate = useNavigate()
  const plan = detailQuery.data
  const [horizonOverride, setHorizonOverride] = useState<PlanHorizon | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [refreshOpen, setRefreshOpen] = useState(false)
  const [refreshHorizon, setRefreshHorizon] = useState<VcpActualsHorizon>('T12')
  const horizon: PlanHorizon = horizonOverride ?? plan?.projectionMonths ?? 36

  const projectQuery = useVcpPlanProjectQuery(planKey, {
    updatedAt: plan?.updatedAt,
    unitCount: plan?.units.length ?? 0,
    months: horizon,
  })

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

  const projection = projectQuery.data ?? null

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
        </div>
        <div className="flex flex-wrap gap-2">
          {plan.kind === 'planner' && canRefreshFromActuals ? (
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
              onClick={() => void mutations.setStatus.mutateAsync({ status: s })}
            >
              Mark {s.replace('_', ' ')}
            </Button>
          ))}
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

      {mutations.setStatus.isError ||
      mutations.patchPlan.isError ||
      mutations.refreshFromActuals.isError ||
      mutations.createUnit.isError ||
      mutations.patchUnit.isError ||
      mutations.createGroup.isError ||
      projectQuery.isError ? (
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
                projectQuery.error,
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
            {projectQuery.isFetching ? <Spinner className="size-4" /> : null}
          </div>
        </CardHeader>
        <CardContent>
          {plan.units.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              Add sites in Breakout to see plan and group projections.
            </p>
          ) : projection == null && projectQuery.isLoading ? (
            <div className="flex items-center gap-2 py-2">
              <Spinner className="size-4" />
              <span className="text-muted-foreground text-sm">Running projection…</span>
            </div>
          ) : projection != null ? (
            <VcpPlanProjectionDashboard plan={plan} projection={projection} />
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
        <CardContent>
          <VcpPlanStructureTree
            plan={plan}
            projection={projection}
            onCreateGroup={(body) => mutations.createGroup.mutateAsync(body)}
            onCreateUnit={(body) => mutations.createUnit.mutateAsync(body)}
            onPatchUnit={(unitSlug, body) => mutations.patchUnit.mutateAsync({ unitSlug, body })}
            onDeleteGroup={(groupSlug) => void mutations.deleteGroup.mutateAsync(groupSlug)}
            onDeleteUnit={(unitSlug) => void mutations.deleteUnit.mutateAsync(unitSlug)}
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
