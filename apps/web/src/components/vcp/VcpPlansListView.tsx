import { useFeatureAccessQuery } from '@/hooks/useFeatureAccess'
import { useOpsScopePracticesQuery } from '@/hooks/useOpsScopePractices'
import { useSessionQuery } from '@/hooks/useSession'
import { useVcpPlanMutations, useVcpPlansQuery } from '@/hooks/useVcpPlans'
import { canCreateVcpPlanFromActuals } from '@/lib/vcpPlanAccess'
import { vcpPlanKindLabel } from '@/lib/vcpPlanKind'
import { ApiError } from '@quiver/api-client'
import { formatDateTime } from '@/lib/format'
import { vcpPlansPaths } from '@/lib/vcpPlansPaths'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import { ToggleGroup, ToggleGroupItem } from '@quiver/core-ui/components/ui/toggle-group'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import {
  addPlanMonths,
  currentPlanMonth,
  formatPlanMonthLabel,
  monthKey,
  parseMonthKey,
  startDateFromPlanMonth,
  VCP_PLAN_STATUSES,
  type VcpActualsHorizon,
  type VcpPlanStatus,
} from '@quiver/types'
import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'

const PLAN_HORIZONS = [12, 24, 36, 60] as const

function statusBadgeVariant(
  status: VcpPlanStatus,
): 'default' | 'secondary' | 'outline' | 'destructive' {
  if (status === 'approved' || status === 'active') return 'default'
  if (status === 'closed') return 'secondary'
  if (status === 'in_review') return 'outline'
  return 'secondary'
}

type CreateMode = 'actuals' | 'empty'

export function VcpPlansListView() {
  const [statusFilter, setStatusFilter] = useState<VcpPlanStatus | 'all'>('all')
  const [newName, setNewName] = useState('')
  const [createMode, setCreateMode] = useState<CreateMode>('actuals')
  const [actualsHorizon, setActualsHorizon] = useState<VcpActualsHorizon>('T12')
  const [projectionMonths, setProjectionMonths] = useState<12 | 24 | 36 | 60>(36)
  const [startMonth, setStartMonth] = useState(() => monthKey(currentPlanMonth()))
  const featureAccess = useFeatureAccessQuery()
  const session = useSessionQuery()
  const opsScope = useOpsScopePracticesQuery()
  const canFromActuals = canCreateVcpPlanFromActuals({
    features: featureAccess.data,
    nonclinicalScopeKind: session.data?.principal.nonclinicalScopeKind,
    operationalScopeOrgCount: opsScope.data?.operationalScopeOrgCount,
    opsScopeReady: opsScope.isSuccess,
  })
  const query = useVcpPlansQuery(statusFilter === 'all' ? undefined : statusFilter)
  const { createPlan, createPlanFromBreakout } = useVcpPlanMutations()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { detailPath } = vcpPlansPaths(pathname)

  const effectiveMode: CreateMode =
    canFromActuals ? createMode : 'empty'

  const createPending = createPlan.isPending || createPlanFromBreakout.isPending
  const createError = createPlan.error ?? createPlanFromBreakout.error

  const onCreate = async () => {
    const name = newName.trim()
    const start = parseMonthKey(startMonth)
    if (name.length === 0 || start == null) return
    const startDate = startDateFromPlanMonth(start)
    const detail =
      effectiveMode === 'actuals'
        ? await createPlanFromBreakout.mutateAsync({
            name,
            actualsHorizon,
            startDate,
            projectionMonths,
          })
        : await createPlan.mutateAsync({
            name,
            kind: 'calculator',
            startDate,
            projectionMonths,
          })
    setNewName('')
    void navigate(detailPath(detail.slug))
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5">
      <header className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Value Creation Plans</h1>
          <p className="text-muted-foreground mt-1 max-w-2xl text-sm">
            Start from measured clinic actuals or an empty structure, then model scenarios per site
            in Plan Details.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" asChild>
          <Link to="/vcp">Open Calculator</Link>
        </Button>
      </header>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">New plan</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {canFromActuals ? (
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              value={effectiveMode}
              onValueChange={(v) => {
                if (v === 'actuals' || v === 'empty') setCreateMode(v)
              }}
              aria-label="Create plan mode"
            >
              <ToggleGroupItem value="actuals">From clinic actuals</ToggleGroupItem>
              <ToggleGroupItem value="empty">Empty plan</ToggleGroupItem>
            </ToggleGroup>
          ) : null}

          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
            <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:min-w-[14rem]">
              <Label htmlFor="plan-name">Plan name</Label>
              <Input
                id="plan-name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="FY27 acquisition model"
              />
            </div>

            {effectiveMode === 'actuals' ? (
              <div className="flex min-w-0 flex-col gap-1.5">
                <Label>Actuals horizon</Label>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  value={actualsHorizon}
                  onValueChange={(v) => {
                    if (v === 'T3' || v === 'T12') setActualsHorizon(v)
                  }}
                >
                  <ToggleGroupItem value="T3">T3</ToggleGroupItem>
                  <ToggleGroupItem value="T12">T12</ToggleGroupItem>
                </ToggleGroup>
              </div>
            ) : null}

            <div className="flex min-w-0 flex-col gap-1.5">
              <Label htmlFor="plan-start-month">Start month</Label>
              <Input
                id="plan-start-month"
                type="month"
                value={startMonth}
                onChange={(e) => setStartMonth(e.target.value)}
              />
              {(() => {
                const start = parseMonthKey(startMonth)
                if (start == null) return null
                const end = addPlanMonths(start, projectionMonths - 1)
                return (
                  <p className="text-muted-foreground text-xs">
                    Ends {formatPlanMonthLabel(end)}
                  </p>
                )
              })()}
            </div>

            <div className="flex min-w-0 flex-col gap-1.5">
              <Label>Projection horizon</Label>
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                value={String(projectionMonths)}
                onValueChange={(v) => {
                  const n = Number.parseInt(v, 10)
                  if (n === 12 || n === 24 || n === 36 || n === 60) setProjectionMonths(n)
                }}
              >
                {PLAN_HORIZONS.map((m) => (
                  <ToggleGroupItem key={m} value={String(m)}>
                    {m} mo
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>

            <Button
              type="button"
              onClick={() => void onCreate()}
              disabled={
                newName.trim().length === 0 || parseMonthKey(startMonth) == null || createPending
              }
            >
              {createPending ? (
                <Spinner className="size-4" />
              ) : effectiveMode === 'actuals' ? (
                'Create from actuals'
              ) : (
                'Create empty plan'
              )}
            </Button>
          </div>

          {effectiveMode === 'actuals' ? (
            <p className="text-muted-foreground text-xs">
              Builds groups and site units from your org breakout, including Unattributed when it
              has activity.
            </p>
          ) : (
            <p className="text-muted-foreground text-xs">
              Starts with no sites. Add groups and locations in Breakout on Plan Details.
            </p>
          )}
        </CardContent>
      </Card>

      {createError ? (
        <Alert variant="destructive">
          <AlertTitle>Could not create plan</AlertTitle>
          <AlertDescription>
            {createError instanceof ApiError
              ? (createError.detail ?? createError.message)
              : createError instanceof Error
                ? createError.message
                : 'Unexpected error'}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="flex items-center gap-2">
        <span className="text-muted-foreground text-sm">Status</span>
        <Select
          value={statusFilter}
          onValueChange={(v) => setStatusFilter(v as VcpPlanStatus | 'all')}
        >
          <SelectTrigger size="sm" className="w-[10rem]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All</SelectItem>
            {VCP_PLAN_STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                {s.replace('_', ' ')}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {query.isLoading ? (
        <div className="flex items-center gap-2 py-12">
          <Spinner className="size-5" />
          <span className="text-muted-foreground text-sm">Loading plans…</span>
        </div>
      ) : query.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Unable to load plans</AlertTitle>
          <AlertDescription>
            {query.error instanceof Error ? query.error.message : 'Unexpected error'}
          </AlertDescription>
        </Alert>
      ) : (
        <Card>
          <CardContent className="pt-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Sites</TableHead>
                  <TableHead className="text-right">Groups</TableHead>
                  <TableHead>Updated</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(query.data?.plans ?? []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-muted-foreground text-sm">
                      No plans yet. Create one above or save from the Calculator.
                    </TableCell>
                  </TableRow>
                ) : (
                  query.data!.plans.map((p) => (
                    <TableRow key={p.slug}>
                      <TableCell>
                        <Link
                          to={detailPath(p.slug)}
                          className="text-primary font-medium hover:underline"
                        >
                          {p.name}
                        </Link>
                      </TableCell>
                      <TableCell>
                        <Badge variant={p.kind === 'planner' ? 'default' : 'outline'}>
                          {vcpPlanKindLabel(p.kind)}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant={statusBadgeVariant(p.status)}>
                          {p.status.replace('_', ' ')}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{p.unitCount}</TableCell>
                      <TableCell className="text-right tabular-nums">{p.groupCount}</TableCell>
                      <TableCell className="text-muted-foreground text-sm">
                        {formatDateTime(p.updatedAt)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
