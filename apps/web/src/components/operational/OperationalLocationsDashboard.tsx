import { EmptyState } from '@/components/common/EmptyState'
import { LocationSummaryCard } from '@/components/operational/LocationSummaryCard'
import { OpsMetricStrip } from '@/components/operational/OpsMetricStrip'
import { buildOpsSignals } from '@/components/operational/opsSignals'
import { useEquipmentList } from '@/hooks/useEquipment'
import { useLocationsList } from '@/hooks/useLocations'
import { useOpsLicensesList } from '@/hooks/useOpsLicenses'
import { useVendorContractsList } from '@/hooks/useVendorContracts'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { MapPin } from 'lucide-react'
import { useMemo } from 'react'

/**
 * Portfolio locations list as a KPI strip + card grid.
 * The table lens ({@link OperationalLocationList}) remains for embedded detail sections.
 */
export function OperationalLocationsDashboard() {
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

  if (cards.length === 0) {
    return (
      <EmptyState
        title="No locations yet"
        description="Practice sites across your portfolio appear here for facilities management."
        icon={MapPin}
      />
    )
  }

  return (
    <div className="flex flex-col gap-6">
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
          />
        ))}
      </div>
    </div>
  )
}
