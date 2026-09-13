import { EmptyState } from '@/components/common/EmptyState'
import { OperatingUnitForm } from '@/components/operational/OperatingUnitForm'
import {
  OPERATING_UNIT_LIST_SUBTITLE,
  type OperatingUnitHelpVariant,
} from '@/components/operational/operatingUnitHelp'
import { OperatingUnitSummaryCard } from '@/components/operational/OperatingUnitSummaryCard'
import { OpsMetricStrip } from '@/components/operational/OpsMetricStrip'
import { buildOpsSignals } from '@/components/operational/opsSignals'
import { useEquipmentList } from '@/hooks/useEquipment'
import { useLocationsList } from '@/hooks/useLocations'
import { useOperatingUnitsList } from '@/hooks/useOperatingUnits'
import { useOpsLicensesList } from '@/hooks/useOpsLicenses'
import { useVendorContractsList } from '@/hooks/useVendorContracts'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Layers } from 'lucide-react'
import { useMemo, useState } from 'react'

type OperationalOperatingUnitsListProps = {
  /** When set, only units owned by this practice; create prefills that owner. */
  ownerPracticeSlug?: string
  /** Admin / operator viewing a practice-group Network (session home may not be the group). */
  isPracticeGroup?: boolean
  /** Empty-state copy. Defaults from isPracticeGroup / scoped owner. */
  variant?: OperatingUnitHelpVariant
  /** Detail href for a unit card. Defaults to `/operational/operating-units/:slug`. */
  unitHref?: (unitSlug: string) => string
}

export function OperationalOperatingUnitsList({
  ownerPracticeSlug,
  isPracticeGroup = false,
  variant,
  unitHref,
}: OperationalOperatingUnitsListProps = {}) {
  const [formOpen, setFormOpen] = useState(false)
  const unitsQuery = useOperatingUnitsList({})
  const scoped = ownerPracticeSlug != null && ownerPracticeSlug.length > 0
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
    const units = [...(unitsQuery.data ?? [])]
      .filter((u) => !scoped || u.ownerOrgSlug === ownerPracticeSlug)
      .sort((a, b) => a.name.localeCompare(b.name))
    return units.map((unit) => {
      const signals = buildOpsSignals(input, {
        practiceSlug: unit.kind === 'group' ? undefined : unit.ownerOrgSlug,
        operatingUnitSlug: unit.slug,
        operatingUnitMemberLeafSlugs: (unit.memberLeafUnits ?? []).map((m) => m.slug),
        operatingUnitMemberLocationSlugs: (unit.memberLocations ?? []).map((m) => m.slug),
      })
      return { unit, signals }
    })
  }, [unitsQuery.data, input, ownerPracticeSlug, scoped])

  const rollupsLoading =
    locationsQuery.isLoading ||
    contractsQuery.isLoading ||
    licensesQuery.isLoading ||
    equipmentQuery.isLoading

  return (
    <div className="flex flex-col gap-6">
      <div className="flex justify-end">
        <Button type="button" onClick={() => setFormOpen(true)}>
          Add operating unit
        </Button>
      </div>

      {unitsQuery.isLoading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
          <Skeleton className="h-64 w-full" />
        </div>
      ) : unitsQuery.isError ? (
        <p className="text-destructive text-sm" role="alert">
          Failed to load operating units.
        </p>
      ) : cards.length === 0 ? (
        <EmptyState
          title="No operating units yet"
          description={
            OPERATING_UNIT_LIST_SUBTITLE[
              variant ?? (isPracticeGroup ? 'practiceGroup' : 'practice')
            ]
          }
          icon={Layers}
        />
      ) : (
        <>
          {scoped ? null : (
            <OpsMetricStrip
              signals={portfolioSignals}
              leading={{
                label: 'Operating units',
                value: cards.length,
                hint: `${portfolioSignals.counts.locations} locations across portfolio`,
              }}
              loading={rollupsLoading}
            />
          )}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {cards.map(({ unit, signals }) => (
              <OperatingUnitSummaryCard
                key={unit.slug}
                name={unit.name}
                slug={unit.slug}
                ownerName={unit.ownerName}
                ownerOrgSlug={unit.ownerOrgSlug}
                code={unit.code}
                signals={signals}
                loading={rollupsLoading}
                hideOwnerLink={scoped}
                kind={unit.kind}
                href={unitHref?.(unit.slug)}
              />
            ))}
          </div>
        </>
      )}

      <OperatingUnitForm
        open={formOpen}
        onOpenChange={setFormOpen}
        unit={null}
        initialOwnerPracticeSlug={isPracticeGroup ? undefined : ownerPracticeSlug}
        allowPracticeGroupOwner={isPracticeGroup}
      />
    </div>
  )
}
