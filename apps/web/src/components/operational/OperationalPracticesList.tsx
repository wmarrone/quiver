import { EmptyState } from '@/components/common/EmptyState'
import { OpsMetricStrip } from '@/components/operational/OpsMetricStrip'
import { PracticeSummaryCard } from '@/components/operational/PracticeSummaryCard'
import { buildOpsSignals } from '@/components/operational/opsSignals'
import { useEquipmentList } from '@/hooks/useEquipment'
import { useLocationsList } from '@/hooks/useLocations'
import { useOpsLicensesList } from '@/hooks/useOpsLicenses'
import { useOpsScopePracticesQuery } from '@/hooks/useOpsScopePractices'
import { useVendorContractsList } from '@/hooks/useVendorContracts'
import { formatOrgNameWithEhrBinding } from '@quiver/types'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Landmark } from 'lucide-react'
import { useMemo } from 'react'

export function OperationalPracticesList() {
  const practicesQuery = useOpsScopePracticesQuery()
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
    const practices = [...(practicesQuery.data?.practices ?? [])].sort((a, b) =>
      a.name.localeCompare(b.name),
    )
    return practices.map((p) => {
      const signals = buildOpsSignals(input, { practiceSlug: p.orgSlug })
      const states = [
        ...new Set(
          input.locations
            .filter(
              (l) => l.ownerOrgSlug === p.orgSlug && l.state != null && l.state.trim().length > 0,
            )
            .map((l) => l.state!.trim().toUpperCase()),
        ),
      ].sort()
      return { practice: p, signals, states }
    })
  }, [practicesQuery.data?.practices, input])

  const rollupsLoading =
    locationsQuery.isLoading ||
    contractsQuery.isLoading ||
    licensesQuery.isLoading ||
    equipmentQuery.isLoading

  if (practicesQuery.isLoading) {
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

  if (practicesQuery.isError) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Failed to load practices.
      </p>
    )
  }

  if (cards.length === 0) {
    return (
      <EmptyState
        title="No practices in portfolio"
        description="Portfolio practices appear here once portfolio relationships are in place."
        icon={Landmark}
      />
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <OpsMetricStrip
        signals={portfolioSignals}
        leading={{
          label: 'Practices',
          value: cards.length,
          hint: `${portfolioSignals.counts.locations} locations across portfolio`,
        }}
        loading={rollupsLoading}
      />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {cards.map(({ practice, signals, states }) => (
          <PracticeSummaryCard
            key={practice.orgSlug}
            name={formatOrgNameWithEhrBinding(practice)}
            orgSlug={practice.orgSlug}
            signals={signals}
            states={states}
            loading={rollupsLoading}
          />
        ))}
      </div>
    </div>
  )
}
