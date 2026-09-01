import { EmptyState } from '@/components/common/EmptyState'
import { DeactivateLocationDialog } from '@/components/locations/DeactivateLocationDialog'
import { formatLocationStreet } from '@/components/locations/formatLocationStreet'
import { LocationForm } from '@/components/locations/LocationForm'
import { DocumentsPanel } from '@/components/operational/DocumentsPanel'
import { ExternalCredentialsPanel } from '@/components/operational/ExternalCredentialsPanel'
import { downloadLocationsCsv } from '@/components/operational/locationsCsv'
import {
  locationMatchesOpsContext,
  mergeOpsListContext,
  type OpsListContext,
} from '@/components/operational/opsListContext'
import { OPS_LENS_ALL, OpsOuTagFilters } from '@/components/operational/OpsOuTagFilters'
import { useEquipmentList } from '@/hooks/useEquipment'
import { useLocationsList } from '@/hooks/useLocations'
import { useOpsLicensesList } from '@/hooks/useOpsLicenses'
import { useOpsScopePracticesQuery } from '@/hooks/useOpsScopePractices'
import { useVendorContractsList } from '@/hooks/useVendorContracts'
import type { LocationResponse } from '@quiver/types'
import {
  CLINIC_TYPE_BY_KEY,
  LOCATION_TENURE_BY_KEY,
  OPERATIONAL_STATUS_BY_KEY,
} from '@quiver/types'
import {
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from '@quiver/core-ui/components/data-table'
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

function formatPhone(loc: LocationResponse): string {
  if (loc.phone == null || loc.phone.trim().length === 0) return '—'
  if (loc.phoneExt != null && loc.phoneExt.trim().length > 0) {
    return `${loc.phone} x${loc.phoneExt}`
  }
  return loc.phone
}

type LocationRollups = {
  contracts: number
  licenses: number
  equipment: number
}

type LocationRow = LocationResponse & {
  streetDisplay: string
  phoneDisplay: string
  rollup: LocationRollups
}

type OperationalLocationListProps = {
  context?: OpsListContext
  /** When true, hide the Add location button (parent toolbar owns create). */
  hideAddButton?: boolean
  /** Scroll rows inside the table card within the parent height (dashboard list mode). */
  fillHeight?: boolean
}

export function OperationalLocationList({
  context,
  hideAddButton = false,
  fillHeight = false,
}: OperationalLocationListProps = {}) {
  const [showDeactivated, setShowDeactivated] = useState(false)
  const [practiceFilter, setPracticeFilter] = useState<string>(ALL)
  const [operatingUnitFilter, setOperatingUnitFilter] = useState<string>(OPS_LENS_ALL)
  const [tagFilter, setTagFilter] = useState<string>(OPS_LENS_ALL)
  const [formOpen, setFormOpen] = useState(false)
  const [editLocation, setEditLocation] = useState<LocationResponse | null>(null)
  const [deactivateLoc, setDeactivateLoc] = useState<LocationResponse | null>(null)
  const [docsHost, setDocsHost] = useState<LocationResponse | null>(null)
  const [credsHost, setCredsHost] = useState<LocationResponse | null>(null)
  const hidePractice = context?.practiceSlug != null && context.practiceSlug.length > 0
  const hideOperatingUnit =
    context?.operatingUnitSlug != null && context.operatingUnitSlug.length > 0
  const hideTag = context?.tagSlug != null && context.tagSlug.length > 0

  const effectiveContext = useMemo(
    () =>
      mergeOpsListContext(context, {
        operatingUnitSlug:
          !hideOperatingUnit && operatingUnitFilter !== OPS_LENS_ALL
            ? operatingUnitFilter
            : undefined,
        tagSlug: !hideTag && tagFilter !== OPS_LENS_ALL ? tagFilter : undefined,
      }),
    [context, hideOperatingUnit, hideTag, operatingUnitFilter, tagFilter],
  )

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

  const rollupsLoading =
    contractsQuery.isLoading || licensesQuery.isLoading || equipmentQuery.isLoading

  const rows = useMemo((): LocationRow[] => {
    const raw = listQuery.data ?? []
    return raw
      .filter((l) => {
        if (!locationMatchesOpsContext(l, effectiveContext)) return false
        if (!hidePractice && practiceFilter !== ALL && l.ownerOrgSlug !== practiceFilter) {
          return false
        }
        return true
      })
      .map((loc) => ({
        ...loc,
        streetDisplay: formatLocationStreet(loc),
        phoneDisplay: formatPhone(loc),
        rollup: rollupsBySlug.get(loc.slug) ?? { contracts: 0, licenses: 0, equipment: 0 },
      }))
  }, [listQuery.data, practiceFilter, effectiveContext, hidePractice, rollupsBySlug])

  const columns = useMemo((): ColumnDef<LocationRow>[] => {
    const cols: ColumnDef<LocationRow>[] = []

    if (!hidePractice) {
      cols.push({
        id: 'practice',
        accessorFn: (r) => r.ownerName?.trim() || r.ownerOrgSlug,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Practice" />,
        cell: ({ row }) => (
          <span className="text-muted-foreground text-sm" data-slug={row.original.ownerOrgSlug}>
            {row.original.ownerName?.trim() || '—'}
          </span>
        ),
        meta: { label: 'Practice', sticky: 'left' },
      })
    }

    cols.push(
      {
        id: 'name',
        accessorKey: 'name',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Location" />,
        cell: ({ row }) => (
          <Link
            to={`/operational/locations/${encodeURIComponent(row.original.slug)}`}
            className="text-primary font-medium hover:underline"
          >
            {row.original.name}
          </Link>
        ),
        meta: {
          label: 'Location',
          // Freeze the leading identity column (Practice when shown, otherwise Location).
          sticky: hidePractice ? 'left' : undefined,
          enableColumnFilter: true,
        },
      },
      {
        id: 'address',
        accessorKey: 'streetDisplay',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Address" />,
        cell: ({ row }) => (
          <span
            className="text-muted-foreground block max-w-56 truncate text-sm"
            title={row.original.streetDisplay}
          >
            {row.original.streetDisplay}
          </span>
        ),
        meta: { label: 'Address', enableColumnFilter: true },
      },
      {
        id: 'city',
        accessorFn: (r) => r.city?.trim() || '',
        header: ({ column }) => <DataTableColumnHeader column={column} title="City" />,
        cell: ({ row }) => (
          <span className="text-muted-foreground whitespace-nowrap text-sm">
            {row.original.city?.trim() || '—'}
          </span>
        ),
        meta: { label: 'City', enableColumnFilter: true },
      },
      {
        id: 'state',
        accessorFn: (r) => r.state?.trim() || '',
        header: ({ column }) => <DataTableColumnHeader column={column} title="State" />,
        cell: ({ row }) => (
          <span className="text-muted-foreground whitespace-nowrap text-sm">
            {row.original.state?.trim() || '—'}
          </span>
        ),
        meta: { label: 'State', enableColumnFilter: true },
      },
      {
        id: 'postalCode',
        accessorFn: (r) => r.postalCode?.trim() || '',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Zip" />,
        cell: ({ row }) => (
          <span className="text-muted-foreground whitespace-nowrap text-sm tabular-nums">
            {row.original.postalCode?.trim() || '—'}
          </span>
        ),
        meta: { label: 'Zip', enableColumnFilter: true },
      },
      {
        id: 'phone',
        accessorKey: 'phoneDisplay',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Phone" />,
        cell: ({ row }) => (
          <span
            className="text-muted-foreground max-w-36 truncate text-sm tabular-nums"
            title={row.original.phoneDisplay}
          >
            {row.original.phoneDisplay}
          </span>
        ),
        meta: { label: 'Phone', enableColumnFilter: true },
      },
      {
        id: 'email',
        accessorFn: (r) => r.email?.trim() || '',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Email" />,
        cell: ({ row }) => (
          <span className="text-muted-foreground text-sm">{row.original.email?.trim() || '—'}</span>
        ),
        meta: { label: 'Email', enableColumnFilter: true },
      },
      {
        id: 'clinicType',
        accessorFn: (r) => clinicTypeLabel(r.clinicType),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Clinic type" />,
        cell: ({ getValue }) => (
          <span className="text-muted-foreground text-sm">{String(getValue())}</span>
        ),
        meta: { label: 'Clinic type' },
      },
      {
        id: 'operationalStatus',
        accessorFn: (r) => operationalStatusLabel(r.operationalStatus),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Ops status" />,
        cell: ({ getValue }) => (
          <span className="text-muted-foreground text-sm">{String(getValue())}</span>
        ),
        meta: { label: 'Ops status' },
      },
      {
        id: 'tenure',
        accessorFn: (r) => tenureLabel(r.tenure),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Tenure" />,
        cell: ({ getValue }) => (
          <span className="text-muted-foreground text-sm">{String(getValue())}</span>
        ),
        meta: { label: 'Tenure' },
      },
      {
        id: 'squareFootage',
        accessorFn: (r) => r.squareFootage ?? -1,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Sq ft" />,
        cell: ({ row }) => (
          <span className="text-muted-foreground text-sm">
            {row.original.squareFootage != null ? row.original.squareFootage.toLocaleString() : '—'}
          </span>
        ),
        meta: { label: 'Sq ft' },
      },
      {
        id: 'rooms',
        accessorFn: (r) => r.treatmentRoomCount ?? -1,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Rooms" />,
        cell: ({ row }) => (
          <span className="text-muted-foreground text-sm">
            {row.original.treatmentRoomCount != null ? row.original.treatmentRoomCount : '—'}
          </span>
        ),
        meta: { label: 'Rooms' },
      },
      {
        id: 'contracts',
        accessorFn: (r) => r.rollup.contracts,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Contracts" />,
        cell: ({ row }) => (
          <span className="text-muted-foreground text-sm tabular-nums">
            {rollupsLoading ? '…' : row.original.rollup.contracts}
          </span>
        ),
        meta: { label: 'Contracts' },
      },
      {
        id: 'licenses',
        accessorFn: (r) => r.rollup.licenses,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Licenses" />,
        cell: ({ row }) => (
          <span className="text-muted-foreground text-sm tabular-nums">
            {rollupsLoading ? '…' : row.original.rollup.licenses}
          </span>
        ),
        meta: { label: 'Licenses' },
      },
      {
        id: 'equipment',
        accessorFn: (r) => r.rollup.equipment,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Equipment" />,
        cell: ({ row }) => (
          <span className="text-muted-foreground text-sm tabular-nums">
            {rollupsLoading ? '…' : row.original.rollup.equipment}
          </span>
        ),
        meta: { label: 'Equipment' },
      },
      {
        id: 'docs',
        enableSorting: false,
        enableHiding: false,
        header: () => 'Docs',
        cell: ({ row }) => (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={row.original.deactivatedAt != null}
            onClick={() => setDocsHost(row.original)}
          >
            Docs
          </Button>
        ),
      },
      {
        id: 'credentials',
        enableSorting: false,
        enableHiding: false,
        header: () => 'Credentials',
        cell: ({ row }) => (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={row.original.deactivatedAt != null}
            onClick={() => setCredsHost(row.original)}
          >
            Credentials
          </Button>
        ),
      },
      {
        id: 'actions',
        enableSorting: false,
        enableHiding: false,
        header: () => <div className="text-right">Actions</div>,
        cell: ({ row }) => {
          const loc = row.original
          return (
            <div className="flex justify-end gap-2">
              {loc.deactivatedAt != null ? <Badge variant="outline">Deactivated</Badge> : null}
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
          )
        },
      },
    )

    return cols
  }, [hidePractice, rollupsLoading])

  const practices = practicesQuery.data?.practices ?? []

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

  const toolbar = (
    <>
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
      <OpsOuTagFilters
        operatingUnitFilter={operatingUnitFilter}
        onOperatingUnitChange={setOperatingUnitFilter}
        tagFilter={tagFilter}
        onTagChange={setTagFilter}
        hideOperatingUnit={hideOperatingUnit}
        hideTag={hideTag}
        practiceSlug={context?.practiceSlug}
      />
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
    </>
  )

  const toolbarEnd = !hideAddButton ? (
    <>
      <Button
        type="button"
        variant="outline"
        disabled={rows.length === 0}
        onClick={() => downloadLocationsCsv(rows)}
      >
        Download CSV
      </Button>
      <Button
        type="button"
        onClick={() => {
          setEditLocation(null)
          setFormOpen(true)
        }}
      >
        Add location
      </Button>
    </>
  ) : null

  return (
    <div className={fillHeight ? 'flex h-full min-h-0 flex-col' : 'flex flex-col gap-4'}>
      <DataTable
        data={rows}
        columns={columns}
        getRowId={(r) => String(r.id)}
        accessibleName="Locations"
        toolbar={toolbar}
        toolbarEnd={toolbarEnd}
        searchPlaceholder="Search locations…"
        initialSorting={[{ id: 'name', desc: false }]}
        fillHeight={fillHeight}
        emptyState={
          <EmptyState
            title="No locations match"
            description="Try changing filters or add a location for a practice in your portfolio."
            icon={MapPin}
          />
        }
      />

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
    </div>
  )
}
