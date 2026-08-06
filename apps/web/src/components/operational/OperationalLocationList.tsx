import { EmptyState } from '@/components/common/EmptyState'
import { DeactivateLocationDialog } from '@/components/locations/DeactivateLocationDialog'
import { LocationForm } from '@/components/locations/LocationForm'
import { DocumentsPanel } from '@/components/operational/DocumentsPanel'
import {
  locationMatchesOpsContext,
  type OpsListContext,
} from '@/components/operational/opsListContext'
import { useEquipmentList } from '@/hooks/useEquipment'
import { useLocationsList } from '@/hooks/useLocations'
import { useOpsLicensesList } from '@/hooks/useOpsLicenses'
import { useOpsScopePracticesQuery } from '@/hooks/useOpsScopePractices'
import { useVendorContractsList } from '@/hooks/useVendorContracts'
import type { LocationResponse } from '@quiver/types'
import {
  CLINIC_TYPE_BY_KEY,
  LOCATION_TENURE_BY_KEY,
  LOCATION_TENURES,
  OPERATIONAL_STATUS_BY_KEY,
  OPERATIONAL_STATUSES,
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

const ALL = 'all'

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

function cityState(loc: LocationResponse): string {
  const parts = [loc.city, loc.state].filter((p) => p != null && p.trim().length > 0)
  return parts.length > 0 ? parts.join(', ') : '—'
}

type LocationRollups = {
  contracts: number
  licenses: number
  equipment: number
}

type OperationalLocationListProps = {
  context?: OpsListContext
}

export function OperationalLocationList({ context }: OperationalLocationListProps = {}) {
  const [showDeactivated, setShowDeactivated] = useState(false)
  const [practiceFilter, setPracticeFilter] = useState<string>(ALL)
  const [statusFilter, setStatusFilter] = useState<string>(ALL)
  const [tenureFilter, setTenureFilter] = useState<string>(ALL)
  const [formOpen, setFormOpen] = useState(false)
  const [editLocation, setEditLocation] = useState<LocationResponse | null>(null)
  const [deactivateLoc, setDeactivateLoc] = useState<LocationResponse | null>(null)
  const [docsHost, setDocsHost] = useState<LocationResponse | null>(null)
  const hidePractice = context?.practiceSlug != null && context.practiceSlug.length > 0

  const practicesQuery = useOpsScopePracticesQuery()
  const listQuery = useLocationsList({ includeDeactivated: showDeactivated })
  const contractsQuery = useVendorContractsList({})
  const licensesQuery = useOpsLicensesList({})
  const equipmentQuery = useEquipmentList({})

  const rollupsBySlug = useMemo(() => {
    const map = new Map<string, LocationRollups>()
    const bump = (slug: string, key: keyof LocationRollups) => {
      if (slug.length === 0) return
      const row = map.get(slug) ?? { contracts: 0, licenses: 0, equipment: 0 }
      row[key] += 1
      map.set(slug, row)
    }

    for (const c of contractsQuery.data ?? []) {
      const covered = new Set<string>()
      if (c.locationSlug != null && c.locationSlug.length > 0) {
        covered.add(c.locationSlug)
      }
      for (const slug of c.appliesToLocationSlugs) {
        covered.add(slug)
      }
      for (const slug of covered) {
        bump(slug, 'contracts')
      }
    }
    for (const lic of licensesQuery.data ?? []) {
      const covered = new Set<string>()
      if (lic.locationSlug != null && lic.locationSlug.length > 0) {
        covered.add(lic.locationSlug)
      }
      for (const slug of lic.appliesToLocationSlugs) {
        covered.add(slug)
      }
      for (const slug of covered) {
        bump(slug, 'licenses')
      }
    }
    for (const eq of equipmentQuery.data ?? []) {
      for (const slug of eq.locationSlugs) {
        bump(slug, 'equipment')
      }
    }
    return map
  }, [contractsQuery.data, licensesQuery.data, equipmentQuery.data])

  const rows = useMemo(() => {
    const raw = listQuery.data ?? []
    const filtered = raw.filter((l) => {
      if (context != null && !locationMatchesOpsContext(l, context)) return false
      if (!hidePractice && practiceFilter !== ALL && l.ownerOrgSlug !== practiceFilter) return false
      if (statusFilter !== ALL && l.operationalStatus !== statusFilter) return false
      if (tenureFilter !== ALL && l.tenure !== tenureFilter) return false
      return true
    })
    return [...filtered].sort((a, b) => {
      const byOwner = (a.ownerName || a.ownerOrgSlug).localeCompare(b.ownerName || b.ownerOrgSlug)
      if (byOwner !== 0) return byOwner
      return a.name.localeCompare(b.name)
    })
  }, [listQuery.data, practiceFilter, statusFilter, tenureFilter, context, hidePractice])

  const practices = practicesQuery.data?.practices ?? []
  const rollupsLoading =
    contractsQuery.isLoading || licensesQuery.isLoading || equipmentQuery.isLoading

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
        Failed to load locations.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          {!hidePractice ? (
            <div className="space-y-2">
              <Label>Practice</Label>
              <Select value={practiceFilter} onValueChange={setPracticeFilter}>
                <SelectTrigger className="w-full sm:w-48">
                  <SelectValue placeholder="Practice" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All practices</SelectItem>
                  {practices.map((p) => (
                    <SelectItem key={p.orgSlug} value={p.orgSlug}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <div className="space-y-2">
            <Label>Ops status</Label>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-full sm:w-44">
                <SelectValue placeholder="Ops status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All</SelectItem>
                {OPERATIONAL_STATUSES.map((s) => (
                  <SelectItem key={s.key} value={s.key}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Tenure</Label>
            <Select value={tenureFilter} onValueChange={setTenureFilter}>
              <SelectTrigger className="w-full sm:w-40">
                <SelectValue placeholder="Tenure" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All</SelectItem>
                {LOCATION_TENURES.map((t) => (
                  <SelectItem key={t.key} value={t.key}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-2 pb-2">
            <Switch
              id="show-deactivated-ops-locations"
              checked={showDeactivated}
              onCheckedChange={setShowDeactivated}
            />
            <Label
              htmlFor="show-deactivated-ops-locations"
              className="cursor-pointer text-sm font-normal"
            >
              Load deactivated
            </Label>
          </div>
        </div>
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

      {rows.length === 0 ? (
        <EmptyState
          title="No locations match"
          description="Try changing filters or add a location for a practice in your portfolio."
          icon={MapPin}
        />
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                {!hidePractice ? <TableHead>Practice</TableHead> : null}
                <TableHead>Site</TableHead>
                <TableHead>City/State</TableHead>
                <TableHead>Clinic type</TableHead>
                <TableHead>Ops status</TableHead>
                <TableHead>Tenure</TableHead>
                <TableHead>Sq ft</TableHead>
                <TableHead>Rooms</TableHead>
                <TableHead>Contracts</TableHead>
                <TableHead>Licenses</TableHead>
                <TableHead>Equipment</TableHead>
                <TableHead>Docs</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((loc) => {
                const rollup = rollupsBySlug.get(loc.slug) ?? {
                  contracts: 0,
                  licenses: 0,
                  equipment: 0,
                }
                return (
                  <TableRow key={loc.id}>
                    {!hidePractice ? (
                      <TableCell className="text-muted-foreground text-sm">
                        <span data-slug={loc.ownerOrgSlug}>{loc.ownerName?.trim() || '—'}</span>
                      </TableCell>
                    ) : null}
                    <TableCell className="font-medium">
                      <Link
                        to={`/operational/locations/${encodeURIComponent(loc.slug)}`}
                        className="text-primary hover:underline"
                      >
                        {loc.name}
                      </Link>
                    </TableCell>
                    <TableCell className="text-muted-foreground text-sm">
                      {cityState(loc)}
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
                    <TableCell className="text-muted-foreground text-sm">
                      {loc.treatmentRoomCount != null ? loc.treatmentRoomCount : '—'}
                    </TableCell>
                    <TableCell className="text-muted-foreground text-sm tabular-nums">
                      {rollupsLoading ? '…' : rollup.contracts}
                    </TableCell>
                    <TableCell className="text-muted-foreground text-sm tabular-nums">
                      {rollupsLoading ? '…' : rollup.licenses}
                    </TableCell>
                    <TableCell className="text-muted-foreground text-sm tabular-nums">
                      {rollupsLoading ? '…' : rollup.equipment}
                    </TableCell>
                    <TableCell>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={loc.deactivatedAt != null}
                        onClick={() => setDocsHost(loc)}
                      >
                        Docs
                      </Button>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        {loc.deactivatedAt != null ? (
                          <Badge variant="outline">Deactivated</Badge>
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
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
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
        variant="facilities"
        initialOwnerPracticeSlug={context?.practiceSlug}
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
    </div>
  )
}
