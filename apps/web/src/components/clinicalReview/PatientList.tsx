import { CursorListFooter } from '@/components/common/CursorListFooter'
import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import { useCdrPatients } from '@/hooks/useCdrPatients'
import { useFeatureAccessQuery } from '@/hooks/useFeatureAccess'
import { canAccessFeature } from '@/lib/featureAccess'
import { formatDate, formatDateTime } from '@/lib/format'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Switch } from '@quiver/core-ui/components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { Target, Users } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useEffect, useMemo, useState } from 'react'

type PatientListProps = {
  basePath?: string
  contextLabel?: string
  /** Base path for Bullseye deep links; defaults to /bullseye */
  bullseyeBasePath?: string
}

function displayName(row: {
  displayFullName: string | null
  givenName: string | null
  familyName: string | null
}): string {
  if (row.displayFullName) return row.displayFullName
  const parts = [row.givenName, row.familyName].filter(Boolean)
  return parts.length > 0 ? parts.join(' ') : '—'
}

export function PatientList({
  basePath = '/clinical-review',
  contextLabel,
  bullseyeBasePath = '/bullseye',
}: PatientListProps) {
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [includeDeactivated, setIncludeDeactivated] = useState(false)
  const [hasInsurancePolicy, setHasInsurancePolicy] = useState(false)
  const [hasRemsMeasures, setHasRemsMeasures] = useState(false)

  const featureAccess = useFeatureAccessQuery({ scope: 'route' })
  const canOpenBullseye = canAccessFeature(featureAccess.data, 'bullseye.viewer')
  const showBullseyeActions = hasRemsMeasures && canOpenBullseye && !featureAccess.isLoading

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300)
    return () => clearTimeout(t)
  }, [search])

  const listQuery = useCdrPatients({
    q: debouncedSearch.length > 0 ? debouncedSearch : undefined,
    includeDeactivated,
    ...(hasInsurancePolicy ? { hasInsurancePolicy: true } : {}),
    ...(hasRemsMeasures ? { hasRemsMeasures: true } : {}),
    limit: 50,
  })

  const rows = useMemo(() => listQuery.data?.pages.flatMap((p) => p.items) ?? [], [listQuery.data])

  const filtersActive =
    debouncedSearch.length > 0 || hasInsurancePolicy || hasRemsMeasures || includeDeactivated

  if (listQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (listQuery.isError) {
    return (
      <QueryError message="Failed to load patients." onRetry={() => void listQuery.refetch()} />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Clinical Data Review</h1>
        {contextLabel != null && contextLabel.length > 0 ? (
          <p className="text-muted-foreground font-mono text-sm">{contextLabel}</p>
        ) : null}
      </div>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2 sm:max-w-md sm:flex-1">
          <Label htmlFor="patient-search">Search</Label>
          <Input
            id="patient-search"
            placeholder="Name or EHR id…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <div className="flex items-center gap-2">
            <Switch
              id="has-insurance-policy"
              checked={hasInsurancePolicy}
              onCheckedChange={setHasInsurancePolicy}
            />
            <Label htmlFor="has-insurance-policy">Has insurance policy</Label>
          </div>
          <div className="flex items-center gap-2">
            <Switch
              id="has-rems-measures"
              checked={hasRemsMeasures}
              onCheckedChange={setHasRemsMeasures}
            />
            <Label htmlFor="has-rems-measures">Has REM data</Label>
          </div>
          <div className="flex items-center gap-2">
            <Switch
              id="include-deactivated"
              checked={includeDeactivated}
              onCheckedChange={setIncludeDeactivated}
            />
            <Label htmlFor="include-deactivated">Show deactivated</Label>
          </div>
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon={Users}
          noFilterMatches={filtersActive}
          title={filtersActive ? 'No patients match' : 'No patients yet'}
          description={
            hasRemsMeasures
              ? 'No patients with REM data match your filters.'
              : hasInsurancePolicy
                ? 'No patients with an active insurance policy match your filters.'
                : filtersActive
                  ? 'Try changing search or filters.'
                  : 'Run an EHR sync from the org admin panel first.'
          }
        />
      ) : (
        <>
          <Table accessibleName="Patients">
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>DOB</TableHead>
                <TableHead>EHR id</TableHead>
                <TableHead>Updated</TableHead>
                <TableHead>Status</TableHead>
                {showBullseyeActions ? <TableHead>Actions</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.slug}>
                  <TableCell>
                    <Link
                      className="text-primary font-medium hover:underline"
                      to={`${basePath}/${encodeURIComponent(row.slug)}`}
                    >
                      {displayName(row)}
                    </Link>
                  </TableCell>
                  <TableCell>{formatDate(row.dateOfBirth)}</TableCell>
                  <TableCell className="font-mono text-xs">{row.ehrId ?? '—'}</TableCell>
                  <TableCell className="text-muted-foreground text-xs">
                    {formatDateTime(row.ehrUpdatedAt)}
                  </TableCell>
                  <TableCell>
                    {row.deactivatedAt != null ? (
                      <Badge variant="secondary">Deactivated</Badge>
                    ) : (
                      <Badge variant="outline">Active</Badge>
                    )}
                  </TableCell>
                  {showBullseyeActions ? (
                    <TableCell>
                      <Button variant="outline" size="sm" asChild>
                        <Link to={`${bullseyeBasePath}?patient=${encodeURIComponent(row.slug)}`}>
                          <Target className="mr-2 size-4" />
                          Bullseye
                        </Link>
                      </Button>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <CursorListFooter
            shownCount={rows.length}
            hasMore={listQuery.hasNextPage === true}
            isFetchingMore={listQuery.isFetchingNextPage}
            onLoadMore={() => void listQuery.fetchNextPage()}
            noun="patients"
          />
        </>
      )}
    </div>
  )
}
