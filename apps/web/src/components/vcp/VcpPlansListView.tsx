import { useVcpPlanMutations, useVcpPlansQuery } from '@/hooks/useVcpPlans'
import { formatDateTime } from '@/lib/format'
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { VCP_PLAN_STATUSES, type VcpPlanStatus } from '@quiver/types'
import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { vcpPlansPaths } from '@/lib/vcpPlansPaths'

function statusBadgeVariant(
  status: VcpPlanStatus,
): 'default' | 'secondary' | 'outline' | 'destructive' {
  if (status === 'approved' || status === 'active') return 'default'
  if (status === 'closed') return 'secondary'
  if (status === 'in_review') return 'outline'
  return 'secondary'
}

export function VcpPlansListView() {
  const [statusFilter, setStatusFilter] = useState<VcpPlanStatus | 'all'>('all')
  const [newName, setNewName] = useState('')
  const [newUnitLabel, setNewUnitLabel] = useState('Primary site')
  const query = useVcpPlansQuery(statusFilter === 'all' ? undefined : statusFilter)
  const { createPlan } = useVcpPlanMutations()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { detailPath } = vcpPlansPaths(pathname)

  const onCreate = async () => {
    const name = newName.trim()
    if (name.length === 0) return
    const detail = await createPlan.mutateAsync({
      name,
      kind: 'calculator',
      initialUnit: { label: newUnitLabel.trim() || 'Primary site' },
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
            Named plans with statuses, virtual groups, and site-level models. Save from the
            Calculator or create a draft here.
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
        <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Label htmlFor="plan-name">Plan name</Label>
            <Input
              id="plan-name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="FY27 acquisition model"
            />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Label htmlFor="unit-label">Initial site label</Label>
            <Input
              id="unit-label"
              value={newUnitLabel}
              onChange={(e) => setNewUnitLabel(e.target.value)}
              placeholder="Primary site"
            />
          </div>
          <Button
            type="button"
            onClick={() => void onCreate()}
            disabled={newName.trim().length === 0 || createPlan.isPending}
          >
            {createPlan.isPending ? <Spinner className="size-4" /> : 'Create draft'}
          </Button>
        </CardContent>
      </Card>

      {createPlan.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Could not create plan</AlertTitle>
          <AlertDescription>
            {createPlan.error instanceof Error ? createPlan.error.message : 'Unexpected error'}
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
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Sites</TableHead>
                  <TableHead className="text-right">Groups</TableHead>
                  <TableHead>Updated</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(query.data?.plans ?? []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-muted-foreground text-sm">
                      No plans yet. Create a draft above or save from the Calculator.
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
