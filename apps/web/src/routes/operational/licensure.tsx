import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import { formatDueLabel } from '@/components/operational/opsSignals'
import { useActiveOrgName } from '@/hooks/useActiveOrgName'
import { useStaffRenewals } from '@/hooks/useStaff'
import { formatDate } from '@/lib/format'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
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
import {
  LICENSE_STATUS_BY_KEY,
  STAFF_LICENSE_TYPE_BY_KEY,
  type LicenseSignalSeverity,
  type StaffLicenseRenewalsWindowKey,
} from '@quiver/types'
import { BadgeCheck } from 'lucide-react'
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

function staffLicenseTypeLabel(key: string | null, unknownLabel: string | null): string {
  if (key != null) {
    return STAFF_LICENSE_TYPE_BY_KEY.get(key)?.name ?? key
  }
  return unknownLabel ?? 'Unknown'
}

export default function OperationalLicensureRoute() {
  const orgName = useActiveOrgName()
  const [windowDays, setWindowDays] = useState<StaffLicenseRenewalsWindowKey>('90')
  const [practiceSlug, setPracticeSlug] = useState<string>(ALL_VALUE)
  const [locationSlug, setLocationSlug] = useState<string>(ALL_VALUE)
  const [stateCode, setStateCode] = useState<string>(ALL_VALUE)
  const [search, setSearch] = useState('')

  const renewalsQuery = useStaffRenewals({
    windowDays,
    ...(practiceSlug !== ALL_VALUE ? { practiceSlug } : {}),
    ...(locationSlug !== ALL_VALUE ? { locationSlug } : {}),
    ...(stateCode !== ALL_VALUE ? { state: stateCode } : {}),
    ...(search.trim().length > 0 ? { q: search.trim() } : {}),
  })

  const summary = renewalsQuery.data?.summary
  const practices = renewalsQuery.data?.filterOptions.practices ?? []
  const locations = renewalsQuery.data?.filterOptions.locations ?? []
  const states = renewalsQuery.data?.filterOptions.states ?? []
  const items = renewalsQuery.data?.items ?? []

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Licensure</h1>
          <p className="text-muted-foreground text-sm">
            Provider state license renewals and upcoming expirations. Organization: {orgName}
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/operational/staff">View staff directory</Link>
        </Button>
      </div>

      {renewalsQuery.isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : summary != null ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-muted-foreground text-xs font-medium uppercase tracking-wide">
                Expired / Overdue
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div
                className={
                  summary.expiredOrOverdue > 0
                    ? 'text-destructive text-2xl font-bold tabular-nums'
                    : 'text-2xl font-bold tabular-nums'
                }
              >
                {summary.expiredOrOverdue}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-muted-foreground text-xs font-medium uppercase tracking-wide">
                Due in 0–14 days
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tabular-nums">{summary.dueWithin14Days}</div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-muted-foreground text-xs font-medium uppercase tracking-wide">
                Due in 15–30 days
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tabular-nums">{summary.dueWithin30Days}</div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-muted-foreground text-xs font-medium uppercase tracking-wide">
                Due in 31–90 days
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tabular-nums">{summary.dueWithin90Days}</div>
            </CardContent>
          </Card>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Select
          value={windowDays}
          onValueChange={(v) => setWindowDays(v as StaffLicenseRenewalsWindowKey)}
        >
          <SelectTrigger aria-label="Renewal window" className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="30">Due within 30 days</SelectItem>
            <SelectItem value="60">Due within 60 days</SelectItem>
            <SelectItem value="90">Due within 90 days</SelectItem>
            <SelectItem value="all">All active licenses</SelectItem>
          </SelectContent>
        </Select>

        <Input
          aria-label="Search licenses"
          placeholder="Search provider or license #…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-60"
        />

        {states.length > 0 ? (
          <Select value={stateCode} onValueChange={setStateCode}>
            <SelectTrigger aria-label="Filter by state" className="w-36">
              <SelectValue placeholder="All states" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_VALUE}>All states</SelectItem>
              {states.map((st) => (
                <SelectItem key={st} value={st}>
                  {st}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}

        {practices.length > 1 ? (
          <Select value={practiceSlug} onValueChange={setPracticeSlug}>
            <SelectTrigger aria-label="Filter by practice" className="w-52">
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
            <SelectTrigger aria-label="Filter by location" className="w-52">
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

      {renewalsQuery.isLoading ? (
        <div className="space-y-2" aria-label="Loading renewals">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : renewalsQuery.isError ? (
        <QueryError
          message="Could not load licensure renewals."
          onRetry={() => void renewalsQuery.refetch()}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={BadgeCheck}
          title="No matching state licenses"
          description="No active provider licenses match your current window and filter selection."
        />
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Provider</TableHead>
                <TableHead>State</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>License #</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Due date</TableHead>
                <TableHead>Urgency</TableHead>
                {practices.length > 1 ? <TableHead>Practices</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.slug}>
                  <TableCell className="font-medium">
                    <Link
                      to={`/operational/staff/${encodeURIComponent(item.userSlug)}`}
                      className="hover:underline"
                    >
                      {item.providerFirstName} {item.providerLastName}
                    </Link>
                  </TableCell>
                  <TableCell className="font-mono text-sm">{item.state}</TableCell>
                  <TableCell>
                    {staffLicenseTypeLabel(item.licenseType, item.licenseTypeUnknown)}
                  </TableCell>
                  <TableCell className="font-mono text-sm">{item.licenseNumber}</TableCell>
                  <TableCell>
                    <Badge variant="outline">
                      {LICENSE_STATUS_BY_KEY.get(item.status)?.name ?? item.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground text-sm">
                    {item.dueDate != null ? formatDate(item.dueDate) : '—'}
                  </TableCell>
                  <TableCell>
                    {item.dueDate != null ? (
                      <Badge variant={severityBadgeVariant(item.severity)}>
                        {formatDueLabel(item.daysUntil, item.dueDate)}
                      </Badge>
                    ) : (
                      <span className="text-muted-foreground text-sm">—</span>
                    )}
                  </TableCell>
                  {practices.length > 1 ? (
                    <TableCell className="text-muted-foreground text-sm">
                      {item.practices.map((p) => p.name).join(', ') || '—'}
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
