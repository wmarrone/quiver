import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import { formatDueLabel } from '@/components/operational/opsSignals'
import { useActiveOrgName } from '@/hooks/useActiveOrgName'
import { useStaffList } from '@/hooks/useStaff'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Input } from '@quiver/core-ui/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { daysUntilIsoDate, type LicenseSignalSeverity } from '@quiver/types'
import { Users } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

const ALL_VALUE = '__all__'

function severityBadgeVariant(
  severity: LicenseSignalSeverity | null,
): 'destructive' | 'secondary' | 'outline' {
  if (severity === 'critical') return 'destructive'
  if (severity === 'warning') return 'secondary'
  return 'outline'
}

export default function OperationalStaffRoute() {
  const orgName = useActiveOrgName()
  const [practiceSlug, setPracticeSlug] = useState<string>(ALL_VALUE)
  const [locationSlug, setLocationSlug] = useState<string>(ALL_VALUE)
  const [search, setSearch] = useState('')

  const listQuery = useStaffList({
    ...(practiceSlug !== ALL_VALUE ? { practiceSlug } : {}),
    ...(locationSlug !== ALL_VALUE ? { locationSlug } : {}),
    ...(search.trim().length > 0 ? { q: search.trim() } : {}),
  })

  const practices = listQuery.data?.filterOptions.practices ?? []
  const locations = listQuery.data?.filterOptions.locations ?? []
  const items = listQuery.data?.items ?? []

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Staff</h1>
          <p className="text-muted-foreground text-sm">
            Clinical providers, NPI numbers, and state licensure across your scope. Organization:{' '}
            {orgName}
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/operational/licensure">View renewals queue</Link>
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Input
          aria-label="Search staff"
          placeholder="Search by provider name…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-64"
        />

        {practices.length > 1 ? (
          <Select value={practiceSlug} onValueChange={setPracticeSlug}>
            <SelectTrigger aria-label="Filter by practice" className="w-56">
              <SelectValue placeholder="All practices" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_VALUE}>All practices</SelectItem>
              {practices.map((p) => (
                <SelectItem key={p.slug} value={p.slug}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}

        {locations.length > 0 ? (
          <Select value={locationSlug} onValueChange={setLocationSlug}>
            <SelectTrigger aria-label="Filter by location" className="w-56">
              <SelectValue placeholder="All locations" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_VALUE}>All locations</SelectItem>
              {locations.map((l) => (
                <SelectItem key={l.slug} value={l.slug}>
                  {l.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
      </div>

      {listQuery.isLoading ? (
        <div className="space-y-2" aria-label="Loading staff">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : listQuery.isError ? (
        <QueryError message="Could not load staff list." onRetry={() => void listQuery.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No providers found"
          description="No active clinical providers match your current filters."
        />
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Provider</TableHead>
                {practices.length > 1 ? <TableHead>Practices</TableHead> : null}
                <TableHead>Locations</TableHead>
                <TableHead className="text-right">Active licenses</TableHead>
                <TableHead>Next renewal</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((row) => (
                <TableRow key={row.userSlug}>
                  <TableCell className="font-medium">
                    <Link
                      to={`/operational/staff/${encodeURIComponent(row.userSlug)}`}
                      className="hover:underline"
                    >
                      {row.firstName} {row.lastName}
                    </Link>
                  </TableCell>
                  {practices.length > 1 ? (
                    <TableCell className="text-muted-foreground text-sm">
                      {row.practices.map((p) => p.name).join(', ') || '—'}
                    </TableCell>
                  ) : null}
                  <TableCell className="text-muted-foreground text-sm">
                    {row.locations.map((l) => l.name).join(', ') || '—'}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {row.activeLicenseCount}
                  </TableCell>
                  <TableCell>
                    {row.earliestDueDate != null ? (
                      <Badge variant={severityBadgeVariant(row.worstSeverity)}>
                        {formatDueLabel(daysUntilIsoDate(row.earliestDueDate), row.earliestDueDate)}
                      </Badge>
                    ) : (
                      <span className="text-muted-foreground text-sm">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button asChild variant="ghost" size="sm">
                      <Link to={`/operational/staff/${encodeURIComponent(row.userSlug)}`}>
                        View
                      </Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
