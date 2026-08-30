import { AssignLocationsDialog } from '@/components/operational/AssignLocationsDialog'
import { AssignedLocationsList } from '@/components/operational/AssignedLocationsList'
import { GroupUnitMembersPanel } from '@/components/operational/GroupUnitMembersPanel'
import { EquipmentManagementView } from '@/components/operational/EquipmentManagementView'
import { DeactivateOperatingUnitDialog } from '@/components/operational/DeactivateOperatingUnitDialog'
import { OperatingUnitForm } from '@/components/operational/OperatingUnitForm'
import { OpsAttentionPanel } from '@/components/operational/OpsAttentionPanel'
import { OpsMetricStrip } from '@/components/operational/OpsMetricStrip'
import { OpsLicenseList } from '@/components/operational/OpsLicenseList'
import { OpsSection, type OpsSectionHandle } from '@/components/operational/OpsSection'
import { VendorContractList } from '@/components/operational/VendorContractList'
import {
  buildOpsSignals,
  type AttentionItem,
  type AttentionSection,
} from '@/components/operational/opsSignals'
import { useEquipmentList } from '@/hooks/useEquipment'
import { useLocationsList, useUpdateLocationMutation } from '@/hooks/useLocations'
import { useOperatingUnitGet } from '@/hooks/useOperatingUnits'
import { useOpsLicensesList } from '@/hooks/useOpsLicenses'
import { useVendorContractsList } from '@/hooks/useVendorContracts'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@quiver/core-ui/components/ui/breadcrumb'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { formatOrgNameWithEhrBinding } from '@quiver/types'
import { Fragment, useMemo, useRef, useState, type RefObject } from 'react'
import { Link, useParams } from 'react-router-dom'
import { toast } from 'sonner'

const OPERATIONAL_UNITS_LIST = '/operational/operating-units'

export type OperatingUnitDetailRouteProps = {
  /** When set, used instead of the `:slug` / `:unitSlug` route param. */
  unitSlug?: string
  listHref?: string
  practiceHref?: (ownerOrgSlug: string) => string
  afterDeactivateHref?: string
  parentCrumbs?: { label: string; href: string }[]
}

export default function OperationalOperatingUnitDetailRoute({
  unitSlug: unitSlugProp,
  listHref = OPERATIONAL_UNITS_LIST,
  practiceHref = (ownerOrgSlug) => `/operational/practices/${encodeURIComponent(ownerOrgSlug)}`,
  afterDeactivateHref = OPERATIONAL_UNITS_LIST,
  parentCrumbs = [],
}: OperatingUnitDetailRouteProps = {}) {
  const { slug: rawSlug, unitSlug: rawUnitSlug } = useParams<{ slug?: string; unitSlug?: string }>()
  const slug =
    unitSlugProp ??
    (rawUnitSlug != null && rawUnitSlug.length > 0
      ? decodeURIComponent(rawUnitSlug)
      : rawSlug != null
        ? decodeURIComponent(rawSlug)
        : '')
  const [editOpen, setEditOpen] = useState(false)
  const [deactivateOpen, setDeactivateOpen] = useState(false)
  const [assignOpen, setAssignOpen] = useState(false)
  const [removingSlug, setRemovingSlug] = useState<string | null>(null)
  const unitQuery = useOperatingUnitGet(slug.length > 0 ? slug : undefined)
  const locationsQuery = useLocationsList({ includeDeactivated: false })
  const contractsQuery = useVendorContractsList({})
  const licensesQuery = useOpsLicensesList({})
  const equipmentQuery = useEquipmentList({})
  const updateLocationMut = useUpdateLocationMutation()

  const unit = unitQuery.data

  const input = useMemo(
    () => ({
      locations: locationsQuery.data ?? [],
      contracts: contractsQuery.data ?? [],
      licenses: licensesQuery.data ?? [],
      equipment: equipmentQuery.data ?? [],
    }),
    [locationsQuery.data, contractsQuery.data, licensesQuery.data, equipmentQuery.data],
  )

  const context =
    unit != null
      ? {
          practiceSlug: unit.kind === 'group' ? undefined : unit.ownerOrgSlug,
          operatingUnitSlug: unit.slug,
          operatingUnitMemberLeafSlugs: (unit.memberLeafUnits ?? []).map((m) => m.slug),
          operatingUnitMemberLocationSlugs: (unit.memberLocations ?? []).map((m) => m.slug),
        }
      : {}

  const signals = useMemo(
    () => (unit != null ? buildOpsSignals(input, context) : null),
    // context fields are stable when unit is set
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [input, unit?.slug, unit?.ownerOrgSlug],
  )

  const siteCards = useMemo(() => {
    if (unit == null) return []
    return input.locations
      .filter((l) =>
        unit.kind === 'group'
          ? (unit.memberLeafUnits ?? []).some((m) => m.slug === l.operatingUnitSlug) ||
            (unit.memberLocations ?? []).some((m) => m.slug === l.slug)
          : l.operatingUnitSlug === unit.slug,
      )
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((loc) => {
        const locSignals = buildOpsSignals(input, {
          practiceSlug: unit.ownerOrgSlug,
          locationSlug: loc.slug,
        })
        const rentContracts = input.contracts.filter(
          (c) =>
            c.deactivatedAt == null &&
            c.contractType === 'rent' &&
            c.status !== 'expired' &&
            (c.locationSlug === loc.slug || c.appliesToLocationSlugs.includes(loc.slug)),
        )
        return { loc, signals: locSignals, rentContracts }
      })
  }, [input, unit])

  const locationsSectionRef = useRef<OpsSectionHandle>(null)
  const contractsSectionRef = useRef<OpsSectionHandle>(null)
  const licensesSectionRef = useRef<OpsSectionHandle>(null)
  const equipmentSectionRef = useRef<OpsSectionHandle>(null)

  function focusSection(section: AttentionSection) {
    const map: Record<AttentionSection, RefObject<OpsSectionHandle | null>> = {
      locations: locationsSectionRef,
      contracts: contractsSectionRef,
      licenses: licensesSectionRef,
      equipment: equipmentSectionRef,
    }
    map[section].current?.expandAndScroll()
  }

  function onAttentionSelect(item: AttentionItem) {
    focusSection(item.section)
  }

  async function removeFromUnit(loc: { slug: string; name: string }) {
    setRemovingSlug(loc.slug)
    try {
      await updateLocationMut.mutateAsync({
        slug: loc.slug,
        body: { operatingUnitSlug: null },
      })
      toast.success(`Removed ${loc.name} from this operating unit.`)
    } catch {
      toast.error('Could not remove location.')
    } finally {
      setRemovingSlug(null)
    }
  }

  if (unitQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (slug.length === 0 || unit == null || signals == null) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Operating unit not found.
      </p>
    )
  }

  const loading =
    locationsQuery.isLoading ||
    contractsQuery.isLoading ||
    licensesQuery.isLoading ||
    equipmentQuery.isLoading

  return (
    <div className="flex w-full min-w-0 flex-col gap-6">
      <Breadcrumb className="w-full min-w-0">
        <BreadcrumbList>
          {parentCrumbs.map((crumb) => (
            <Fragment key={crumb.href}>
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link to={crumb.href}>{crumb.label}</Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
            </Fragment>
          ))}
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link to={listHref}>Operating units</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{unit.name}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div data-slug={unit.slug}>
          <h1 className="text-2xl font-semibold tracking-tight">{unit.name}</h1>
          <p className="text-muted-foreground text-sm">
            {unit.kind === 'group' ? 'Practice-group unit in ' : 'Operating unit in '}
            <Link to={practiceHref(unit.ownerOrgSlug)} className="text-primary hover:underline">
              {formatOrgNameWithEhrBinding({
                name: unit.ownerName,
                ehrSystem: unit.ownerEhrSystem,
                ehrPracticeId: unit.ownerEhrPracticeId,
              })}
            </Link>
            {unit.code != null && unit.code.trim().length > 0 ? (
              <span className="text-muted-foreground"> · code {unit.code}</span>
            ) : null}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => setDeactivateOpen(true)}>
            Deactivate
          </Button>
          <Button type="button" onClick={() => setEditOpen(true)}>
            Edit
          </Button>
        </div>
      </div>

      <OpsMetricStrip signals={signals} loading={loading} />

      <OpsAttentionPanel items={signals.attention} variant="full" onSelect={onAttentionSelect} />

      <OpsSection
        ref={locationsSectionRef}
        id="section-locations"
        title={unit.kind === 'group' ? 'Members' : 'Locations'}
        count={signals.counts.locations}
        collapsible={false}
        actions={
          unit.kind === 'group' ? null : (
            <Button type="button" size="sm" onClick={() => setAssignOpen(true)}>
              Assign locations
            </Button>
          )
        }
      >
        {unit.kind === 'group' ? (
          <GroupUnitMembersPanel unit={unit} />
        ) : (
          <AssignedLocationsList
            locations={siteCards.map((c) => c.loc)}
            loading={locationsQuery.isLoading}
            emptyDescription="No locations assigned. Use Assign locations to add locations to this unit."
            onRemove={(loc) => void removeFromUnit(loc)}
            pendingSlug={removingSlug}
          />
        )}
      </OpsSection>

      <OpsSection
        ref={contractsSectionRef}
        id="section-contracts"
        title="Contracts"
        count={signals.counts.contracts}
      >
        <VendorContractList context={context} />
      </OpsSection>

      <OpsSection
        ref={licensesSectionRef}
        id="section-licenses"
        title="Licenses"
        count={signals.counts.licenses}
      >
        <OpsLicenseList context={context} />
      </OpsSection>

      <OpsSection
        ref={equipmentSectionRef}
        id="section-equipment"
        title="Equipment"
        count={signals.counts.equipment}
      >
        <EquipmentManagementView context={context} embedded />
      </OpsSection>

      <OperatingUnitForm open={editOpen} onOpenChange={setEditOpen} unit={unit} />
      <AssignLocationsDialog
        open={assignOpen}
        onOpenChange={setAssignOpen}
        mode="operating_unit"
        unitSlug={unit.slug}
        unitName={unit.name}
        ownerPracticeSlug={unit.ownerOrgSlug}
      />
      <DeactivateOperatingUnitDialog
        unit={unit}
        open={deactivateOpen}
        onOpenChange={setDeactivateOpen}
        afterDeactivateHref={afterDeactivateHref}
      />
    </div>
  )
}
