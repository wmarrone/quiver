import { EmptyState } from '@/components/common/EmptyState'
import { LocationForm } from '@/components/locations/LocationForm'
import { LocationSummaryCard } from '@/components/operational/LocationSummaryCard'
import { downloadLocationsCsv } from '@/components/operational/locationsCsv'
import { OperationalLocationList } from '@/components/operational/OperationalLocationList'
import { OpsMetricStrip } from '@/components/operational/OpsMetricStrip'
import { buildOpsSignals } from '@/components/operational/opsSignals'
import { useEquipmentList } from '@/hooks/useEquipment'
import { useLocationsList } from '@/hooks/useLocations'
import { useOpsLicensesList } from '@/hooks/useOpsLicenses'
import { useVendorContractsList } from '@/hooks/useVendorContracts'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { ToggleGroup, ToggleGroupItem } from '@quiver/core-ui/components/ui/toggle-group'
import { cn } from '@quiver/core-ui/lib/utils'
import { LayoutGrid, List, MapPin } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

type ViewMode = 'cards' | 'list'

type OperationalLocationsDashboardProps = {
  /** Hide owner practice links on cards (single-practice / practice shell). */
  hideOwnerLink?: boolean
  /** Prefill owning practice when creating from a single-practice session. */
  initialOwnerPracticeSlug?: string
}

/**
 * Locations index: KPI strip + Cards|List toggle (portfolio and practice shells).
 */
export function OperationalLocationsDashboard({
  hideOwnerLink = false,
  initialOwnerPracticeSlug,
}: OperationalLocationsDashboardProps = {}) {
  const [formOpen, setFormOpen] = useState(false)
  const [viewMode, setViewMode] = useState<ViewMode>('cards')
  const locationsQuery = useLocationsList({ includeDeactivated: false })
  const contractsQuery = useVendorContractsList({})
  const licensesQuery = useOpsLicensesList({})
  const equipmentQuery = useEquipmentList({})

  const input = useMemo(
    () => ({
      locations: locationsQuery.data ?? [],
      contracts: contractsQuery.data ?? [],
      licenses: licensesQuery.data ?? [],
      equipment: equipmentQuery.data ?? [],
    }),
    [locationsQuery.data, contractsQuery.data, licensesQuery.data, equipmentQuery.data],
  )

  const portfolioSignals = useMemo(() => buildOpsSignals(input, {}), [input])

  const cards = useMemo(() => {
    const locs = [...input.locations].sort((a, b) => a.name.localeCompare(b.name))
    return locs.map((loc) => {
      const signals = buildOpsSignals(input, {
        practiceSlug: loc.ownerOrgSlug,
        locationSlug: loc.slug,
      })
      const rentContracts = input.contracts.filter(
        (c) =>
          c.deactivatedAt == null &&
          c.contractType === 'rent' &&
          c.status !== 'expired' &&
          (c.locationSlug === loc.slug || c.appliesToLocationSlugs.includes(loc.slug)),
      )
      return { loc, signals, rentContracts }
    })
  }, [input])

  const loading =
    locationsQuery.isLoading ||
    contractsQuery.isLoading ||
    licensesQuery.isLoading ||
    equipmentQuery.isLoading

  if (locationsQuery.isLoading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (locationsQuery.isError) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Failed to load locations.
      </p>
    )
  }

  return (
    <div
      className={cn(
        'flex h-full min-h-0 flex-col',
        viewMode === 'list' ? 'gap-4' : 'gap-6 overflow-y-auto',
      )}
    >
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
        <ToggleGroup
          type="single"
          value={viewMode}
          onValueChange={(v) => {
            if (v === 'cards' || v === 'list') setViewMode(v)
          }}
          variant="outline"
          size="sm"
          aria-label="View mode"
        >
          <ToggleGroupItem value="cards" aria-label="Cards view">
            <LayoutGrid className="size-4" />
            Cards
          </ToggleGroupItem>
          <ToggleGroupItem value="list" aria-label="List view">
            <List className="size-4" />
            List
          </ToggleGroupItem>
        </ToggleGroup>
        <Button
          type="button"
          variant="outline"
          disabled={input.locations.length === 0}
          onClick={() => downloadLocationsCsv(input.locations)}
        >
          Download CSV
        </Button>
        <Button type="button" variant="outline" asChild>
          <Link to="/operational/locations/import">Import</Link>
        </Button>
        <Button type="button" onClick={() => setFormOpen(true)}>
          Add location
        </Button>
      </div>

      {cards.length === 0 ? (
        <EmptyState
          title="No locations yet"
          description={
            hideOwnerLink
              ? 'Add a location to start tracking facilities, leases, and equipment for your practice.'
              : 'Add a practice location to start tracking facilities across your portfolio.'
          }
          icon={MapPin}
        />
      ) : viewMode === 'cards' ? (
        <>
          <OpsMetricStrip
            signals={portfolioSignals}
            leading={{
              label: 'Locations',
              value: cards.length,
              hint: `${portfolioSignals.counts.contracts} contracts · ${portfolioSignals.counts.equipment} assets`,
            }}
            loading={loading}
          />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {cards.map(({ loc, signals, rentContracts }) => (
              <LocationSummaryCard
                key={loc.slug}
                location={loc}
                signals={signals}
                rentContracts={rentContracts}
                loading={loading}
                hideOwnerLink={hideOwnerLink}
              />
            ))}
          </div>
        </>
      ) : (
        <div className="min-h-0 flex-1">
          <OperationalLocationList
            hideAddButton
            fillHeight
            context={
              initialOwnerPracticeSlug != null && initialOwnerPracticeSlug.length > 0
                ? { practiceSlug: initialOwnerPracticeSlug }
                : undefined
            }
          />
        </div>
      )}

      <LocationForm
        open={formOpen}
        onOpenChange={setFormOpen}
        location={null}
        variant="facilities"
        initialOwnerPracticeSlug={initialOwnerPracticeSlug}
      />
    </div>
  )
}
