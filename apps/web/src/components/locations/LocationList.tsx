import { ClientPagination } from '@/components/common/ClientPagination'
import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import { DeactivateLocationDialog } from '@/components/locations/DeactivateLocationDialog'
import { formatLocationStreet } from '@/components/locations/formatLocationStreet'
import {
  LocationEhrClinicCell,
  LocationEhrOperatorActions,
  useLocationEhrLinksForOrg,
} from '@/components/locations/LocationEhrOperatorActions'
import { LocationForm } from '@/components/locations/LocationForm'
import { ReportingHoursSetupWizard } from '@/components/reporting/ReportingHoursSetupWizard'
import { DocumentsPanel } from '@/components/operational/DocumentsPanel'
import { ExternalCredentialsPanel } from '@/components/operational/ExternalCredentialsPanel'
import { useClientPagination } from '@/hooks/useClientPagination'
import { useFeatureAccessQuery } from '@/hooks/useFeatureAccess'
import { useLocationsList } from '@/hooks/useLocations'
import { useSessionQuery } from '@/hooks/useSession'
import { canAccessFeature } from '@/lib/featureAccess'
import type { LocationHoursEntry, LocationResponse } from '@quiver/types'
import {
  CLINIC_TYPE_BY_KEY,
  DAYS_OF_WEEK,
  LOCATION_TENURE_BY_KEY,
  OPERATIONAL_STATUS_BY_KEY,
} from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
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
import { MapPin } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { formatDate } from '@/lib/format'

const ALL = 'all'

type LocationListProps = {
  contextLabel?: string
  reportingHoursPath?: string
  appointmentTypesPath?: string
  /** Platform org list only. Shows attach / set-primary / merge. Default off. */
  ehrLinkActionsOrgSlug?: string
}

function typeLabel(t: string): string {
  return t === 'physical' ? 'Physical' : 'Virtual'
}

function clinicTypeLabel(key: string | null): string {
  if (key == null) return '—'
  return CLINIC_TYPE_BY_KEY.get(key)?.name ?? key
}

function operationalStatusLabel(key: string | null): string {
  if (key == null) return '—'
  return OPERATIONAL_STATUS_BY_KEY.get(key)?.name ?? key
}

function tenureLabel(key: string | null): string {
  if (key == null) return '—'
  return LOCATION_TENURE_BY_KEY.get(key)?.name ?? key
}

function hoursSummary(hours: LocationHoursEntry[]): string {
  if (hours.length === 0) return '—'
  const openDays = hours.filter((h) => !h.isClosed)
  if (openDays.length === 0) return 'Closed'
  const byDay = new Map<number, string[]>()
  for (const h of openDays) {
    const label = h.opensAt != null && h.closesAt != null ? `${h.opensAt}–${h.closesAt}` : 'open'
    const list = byDay.get(h.dayOfWeek) ?? []
    list.push(label)
    byDay.set(h.dayOfWeek, list)
  }
  const parts: string[] = []
  for (const d of DAYS_OF_WEEK) {
    const slots = byDay.get(d.code)
    if (slots == null) continue
    parts.push(`${d.shortName} ${slots.join(', ')}`)
  }
  if (parts.length === 0) return '—'
  return parts.length > 3 ? `${parts.slice(0, 3).join('; ')}…` : parts.join('; ')
}

export function LocationList({
  contextLabel,
  reportingHoursPath,
  appointmentTypesPath,
  ehrLinkActionsOrgSlug,
}: LocationListProps) {
  const { data: session } = useSessionQuery()
  const featureAccess = useFeatureAccessQuery()
  const canManageCredentials = canAccessFeature(
    featureAccess.data,
    'operational.facilities.manage',
  )
  const showOwnerColumn = (session?.principal.operationalScopeOrgCount ?? 1) > 1
  const [showDeactivated, setShowDeactivated] = useState(false)
  const [typeFilter, setTypeFilter] = useState<string>(ALL)
  const [statusFilter, setStatusFilter] = useState<string>(ALL)
  const [formOpen, setFormOpen] = useState(false)
  const [suggestOpen, setSuggestOpen] = useState(false)
  const [editLocation, setEditLocation] = useState<LocationResponse | null>(null)
  const [deactivateLoc, setDeactivateLoc] = useState<LocationResponse | null>(null)
  const [docsHost, setDocsHost] = useState<LocationResponse | null>(null)
  const [credsHost, setCredsHost] = useState<LocationResponse | null>(null)

  const ehrLinks = useLocationEhrLinksForOrg(ehrLinkActionsOrgSlug ?? '')
  const listQuery = useLocationsList({
    includeDeactivated: showDeactivated,
    ...(typeFilter !== ALL ? { type: typeFilter as 'physical' | 'virtual' } : {}),
  })

  const rows = useMemo(() => {
    const raw = listQuery.data ?? []
    const filtered =
      statusFilter === 'active'
        ? raw.filter((l) => l.deactivatedAt == null)
        : statusFilter === 'deactivated'
          ? raw.filter((l) => l.deactivatedAt != null)
          : raw
    if (!showOwnerColumn) {
      return filtered
    }
    return [...filtered].sort((a, b) => {
      const byOwner = (a.ownerName || a.ownerOrgSlug).localeCompare(b.ownerName || b.ownerOrgSlug)
      if (byOwner !== 0) return byOwner
      return a.name.localeCompare(b.name)
    })
  }, [listQuery.data, statusFilter, showOwnerColumn])

  const filtersActive = typeFilter !== ALL || statusFilter !== ALL || showDeactivated
  const pagination = useClientPagination(rows, {
    pageSize: 25,
    resetKey: `${typeFilter}|${statusFilter}|${showDeactivated}`,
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
      <QueryError message="Failed to load locations." onRetry={() => void listQuery.refetch()} />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Locations</h1>
        {contextLabel != null && contextLabel.length > 0 ? (
          <p className="text-muted-foreground font-mono text-sm">{contextLabel}</p>
        ) : null}
      </div>

      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          <div className="space-y-2">
            <Label>Type</Label>
            <Select value={typeFilter} onValueChange={setTypeFilter}>
              <SelectTrigger className="w-full sm:w-40">
                <SelectValue placeholder="Type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All types</SelectItem>
                <SelectItem value="physical">Physical</SelectItem>
                <SelectItem value="virtual">Virtual</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Status</Label>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-full sm:w-44">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="deactivated">Deactivated</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-2 pb-2">
            <Switch
              id="show-deactivated-locations"
              checked={showDeactivated}
              onCheckedChange={setShowDeactivated}
            />
            <Label
              htmlFor="show-deactivated-locations"
              className="cursor-pointer text-sm font-normal"
            >
              Load deactivated
            </Label>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => setSuggestOpen(true)}>
            Suggest from appointments
          </Button>
          {reportingHoursPath ? (
            <Button type="button" variant="outline" asChild>
              <Link to={reportingHoursPath}>Provider hours</Link>
            </Button>
          ) : null}
          {appointmentTypesPath ? (
            <Button type="button" variant="outline" asChild>
              <Link to={appointmentTypesPath}>Appointment types</Link>
            </Button>
          ) : null}
          <Button
            type="button"
            onClick={() => {
              setEditLocation(null)
              setFormOpen(true)
            }}
          >
            Add location
          </Button>
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          title={filtersActive ? 'No locations match' : 'No locations yet'}
          description={
            filtersActive
              ? 'Try changing filters or add a location.'
              : 'Add a location to get started.'
          }
          icon={MapPin}
          noFilterMatches={filtersActive}
        />
      ) : (
        <>
          <Table accessibleName="Locations">
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                {showOwnerColumn ? <TableHead>Owner</TableHead> : null}
                <TableHead>Address</TableHead>
                <TableHead>City</TableHead>
                <TableHead>State</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Clinic type</TableHead>
                <TableHead>Ops status</TableHead>
                <TableHead>Tenure</TableHead>
                <TableHead>Sq ft</TableHead>
                <TableHead>Hours</TableHead>
                <TableHead>Status</TableHead>
                {ehrLinkActionsOrgSlug != null ? <TableHead>EHR clinics</TableHead> : null}
                <TableHead>Created</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pagination.pageItems.map((loc) => (
                <TableRow key={loc.id}>
                  <TableCell className="font-medium">{loc.name}</TableCell>
                  {showOwnerColumn ? (
                    <TableCell className="text-muted-foreground text-sm">
                      <span data-slug={loc.ownerOrgSlug}>{loc.ownerName?.trim() || '—'}</span>
                    </TableCell>
                  ) : null}
                  <TableCell
                    className="text-muted-foreground max-w-56 truncate text-sm"
                    title={formatLocationStreet(loc)}
                  >
                    {formatLocationStreet(loc)}
                  </TableCell>
                  <TableCell className="text-muted-foreground text-sm whitespace-nowrap">
                    {loc.city?.trim() || '—'}
                  </TableCell>
                  <TableCell className="text-muted-foreground text-sm whitespace-nowrap">
                    {loc.state?.trim() || '—'}
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary">{typeLabel(loc.type)}</Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground text-sm">
                    {clinicTypeLabel(loc.clinicType)}
                  </TableCell>
                  <TableCell className="text-muted-foreground text-sm">
                    {operationalStatusLabel(loc.operationalStatus)}
                  </TableCell>
                  <TableCell className="text-muted-foreground text-sm">
                    {tenureLabel(loc.tenure)}
                  </TableCell>
                  <TableCell className="text-muted-foreground text-sm">
                    {loc.squareFootage != null ? loc.squareFootage.toLocaleString() : '—'}
                  </TableCell>
                  <TableCell
                    className="text-muted-foreground max-w-[14rem] truncate text-sm"
                    title={hoursSummary(loc.hours)}
                  >
                    {hoursSummary(loc.hours)}
                  </TableCell>
                  <TableCell>
                    {loc.deactivatedAt != null ? (
                      <Badge variant="outline">Deactivated</Badge>
                    ) : (
                      <Badge variant="default">Active</Badge>
                    )}
                  </TableCell>
                  {ehrLinkActionsOrgSlug != null ? (
                    <TableCell>
                      <LocationEhrClinicCell locationSlug={loc.slug} links={ehrLinks} />
                    </TableCell>
                  ) : null}
                  <TableCell className="text-muted-foreground text-sm">
                    {formatDate(loc.createdAt)}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={loc.deactivatedAt != null}
                        onClick={() => setDocsHost(loc)}
                      >
                        Docs
                      </Button>
                      {canManageCredentials ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={loc.deactivatedAt != null}
                          onClick={() => setCredsHost(loc)}
                        >
                          Credentials
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={loc.deactivatedAt != null}
                        onClick={() => {
                          setEditLocation(loc)
                          setFormOpen(true)
                        }}
                      >
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={loc.deactivatedAt != null}
                        onClick={() => setDeactivateLoc(loc)}
                      >
                        Deactivate
                      </Button>
                      {ehrLinkActionsOrgSlug != null ? (
                        <LocationEhrOperatorActions
                          orgSlug={ehrLinkActionsOrgSlug}
                          location={loc}
                          allLocations={rows}
                          links={ehrLinks}
                        />
                      ) : null}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <ClientPagination pagination={pagination} />
        </>
      )}

      <LocationForm
        open={formOpen}
        onOpenChange={(o) => {
          setFormOpen(o)
          if (!o) {
            setEditLocation(null)
          }
        }}
        location={editLocation}
      />
      {deactivateLoc != null ? (
        <DeactivateLocationDialog
          location={deactivateLoc}
          open
          onOpenChange={(o) => {
            if (!o) {
              setDeactivateLoc(null)
            }
          }}
        />
      ) : null}
      {docsHost != null ? (
        <DocumentsPanel
          hostType="location"
          hostSlug={docsHost.slug}
          hostLabel={docsHost.name}
          open={docsHost != null}
          onOpenChange={(open) => {
            if (!open) setDocsHost(null)
          }}
        />
      ) : null}
      {credsHost != null ? (
        <ExternalCredentialsPanel
          hostType="location"
          hostSlug={credsHost.slug}
          hostLabel={credsHost.name}
          open={credsHost != null}
          onOpenChange={(open) => {
            if (!open) setCredsHost(null)
          }}
        />
      ) : null}
      {suggestOpen ? (
        <ReportingHoursSetupWizard open initialStep={1} onOpenChange={setSuggestOpen} />
      ) : null}
    </div>
  )
}
