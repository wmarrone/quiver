import { useCdrPatients } from '@/hooks/useCdrPatients'
import { Badge } from '@quiver/core-ui/components/ui/badge'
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
import { Link } from 'react-router-dom'
import { useEffect, useState } from 'react'

type PatientListProps = {
  basePath?: string
  contextLabel?: string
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

export function PatientList({ basePath = '/clinical-review', contextLabel }: PatientListProps) {
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [includeDeactivated, setIncludeDeactivated] = useState(false)
  const [hasInsurancePolicy, setHasInsurancePolicy] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300)
    return () => clearTimeout(t)
  }, [search])

  const listQuery = useCdrPatients({
    q: debouncedSearch.length > 0 ? debouncedSearch : undefined,
    includeDeactivated,
    ...(hasInsurancePolicy ? { hasInsurancePolicy: true } : {}),
    limit: 50,
  })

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
      <p className="text-destructive text-sm" role="alert">
        Failed to load patients.
      </p>
    )
  }

  const rows = listQuery.data?.items ?? []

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
              id="include-deactivated"
              checked={includeDeactivated}
              onCheckedChange={setIncludeDeactivated}
            />
            <Label htmlFor="include-deactivated">Show deactivated</Label>
          </div>
        </div>
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>DOB</TableHead>
            <TableHead>EHR id</TableHead>
            <TableHead>Updated</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={5} className="text-muted-foreground text-center">
                {hasInsurancePolicy
                  ? 'No patients with an active insurance policy match your filters.'
                  : 'No patients found. Run an EHR sync from the org admin panel first.'}
              </TableCell>
            </TableRow>
          ) : (
            rows.map((row) => (
              <TableRow key={row.slug}>
                <TableCell>
                  <Link
                    className="text-primary font-medium hover:underline"
                    to={`${basePath}/${encodeURIComponent(row.slug)}`}
                  >
                    {displayName(row)}
                  </Link>
                </TableCell>
                <TableCell>{row.dateOfBirth ?? '—'}</TableCell>
                <TableCell className="font-mono text-xs">{row.ehrId ?? '—'}</TableCell>
                <TableCell className="text-muted-foreground text-xs">
                  {row.ehrUpdatedAt != null ? new Date(row.ehrUpdatedAt).toLocaleString() : '—'}
                </TableCell>
                <TableCell>
                  {row.deactivatedAt != null ? (
                    <Badge variant="secondary">Deactivated</Badge>
                  ) : (
                    <Badge variant="outline">Active</Badge>
                  )}
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  )
}
