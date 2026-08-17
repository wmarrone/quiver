import { EquipmentManagementView } from '@/components/operational/EquipmentManagementView'
import { LocationSummaryCard } from '@/components/operational/LocationSummaryCard'
import { OperationalLocationList } from '@/components/operational/OperationalLocationList'
import { OperationalLocationTagsList } from '@/components/operational/OperationalLocationTagsList'
import { OperationalOperatingUnitsList } from '@/components/operational/OperationalOperatingUnitsList'
import { OpsAttentionPanel } from '@/components/operational/OpsAttentionPanel'
import { OpsMetricStrip } from '@/components/operational/OpsMetricStrip'
import { OpsLicenseList } from '@/components/operational/OpsLicenseList'
import { OpsSection, type OpsSectionHandle } from '@/components/operational/OpsSection'
import { OrgProfileForm } from '@/components/operational/OrgProfileForm'
import { PracticeDocumentsView } from '@/components/operational/PracticeDocumentsView'
import { VendorContractList } from '@/components/operational/VendorContractList'
import {
  buildOpsSignals,
  type AttentionItem,
  type AttentionSection,
} from '@/components/operational/opsSignals'
import { formatUsdCompactFromCents } from '@/lib/format'
import { useEquipmentList } from '@/hooks/useEquipment'
import { useLocationTagsList } from '@/hooks/useLocationTags'
import { useLocationsList } from '@/hooks/useLocations'
import { useOperatingUnitsList } from '@/hooks/useOperatingUnits'
import { useOpsLicensesList } from '@/hooks/useOpsLicenses'
import { useOpsScopePracticesQuery } from '@/hooks/useOpsScopePractices'
import { useVendorContractsList } from '@/hooks/useVendorContracts'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@quiver/core-ui/components/ui/breadcrumb'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { useMemo, useRef, type RefObject } from 'react'
import { Link, useParams } from 'react-router-dom'

export default function OperationalPracticeDetailRoute() {
  const { slug: rawSlug } = useParams<{ slug: string }>()
  const slug = rawSlug != null ? decodeURIComponent(rawSlug) : ''
  const practicesQuery = useOpsScopePracticesQuery()
  const locationsQuery = useLocationsList({ includeDeactivated: false })
  const unitsQuery = useOperatingUnitsList({})
  const tagsQuery = useLocationTagsList({})
  const contractsQuery = useVendorContractsList({})
  const licensesQuery = useOpsLicensesList({})
  const equipmentQuery = useEquipmentList({})

  const practice = (practicesQuery.data?.practices ?? []).find((p) => p.orgSlug === slug)

  const input = useMemo(
    () => ({
      locations: locationsQuery.data ?? [],
      contracts: contractsQuery.data ?? [],
      licenses: licensesQuery.data ?? [],
      equipment: equipmentQuery.data ?? [],
    }),
    [locationsQuery.data, contractsQuery.data, licensesQuery.data, equipmentQuery.data],
  )

  const context = practice != null ? { practiceSlug: practice.orgSlug } : {}
  const signals = useMemo(
    () => (practice != null ? buildOpsSignals(input, context) : null),
    // context.practiceSlug is stable when practice is set
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [input, practice?.orgSlug],
  )

  const siteCards = useMemo(() => {
    if (practice == null) return []
    return input.locations
      .filter((l) => l.ownerOrgSlug === practice.orgSlug)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((loc) => {
        const locSignals = buildOpsSignals(input, {
          practiceSlug: practice.orgSlug,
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
  }, [input, practice])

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

  if (practicesQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (slug.length === 0 || practice == null || signals == null) {
    const scopeIsSelfOnly =
      (practicesQuery.data?.practices ?? []).length > 0 &&
      (practicesQuery.data?.practices ?? []).every((p) => p.isSelf)
    return (
      <p className="text-destructive text-sm" role="alert">
        {scopeIsSelfOnly ? 'Practice not found.' : 'Practice not found in your portfolio.'}
      </p>
    )
  }

  const loading =
    locationsQuery.isLoading ||
    contractsQuery.isLoading ||
    licensesQuery.isLoading ||
    equipmentQuery.isLoading

  const contractPreview = signals.attention.filter((a) => a.section === 'contracts')
  const licensePreview = signals.attention.filter((a) => a.section === 'licenses')
  const equipmentPreview = signals.attention.filter((a) => a.section === 'equipment')
  const autoRenewCount = input.contracts.filter(
    (c) =>
      c.deactivatedAt == null &&
      c.autoRenew &&
      (c.ownerOrgSlug === practice.orgSlug ||
        (c.scope === 'network' &&
          (c.appliesToPracticeSlugs.length === 0 ||
            c.appliesToPracticeSlugs.includes(practice.orgSlug)))),
  ).length
  const audiologyCount = input.equipment.filter(
    (e) =>
      e.deactivatedAt == null && e.ownerOrgSlug === practice.orgSlug && e.category === 'audiology',
  ).length
  const businessCount = input.equipment.filter(
    (e) =>
      e.deactivatedAt == null && e.ownerOrgSlug === practice.orgSlug && e.category === 'business',
  ).length

  return (
    <div className="flex w-full min-w-0 flex-col gap-6">
      {practice.isSelf !== true ? (
        <Breadcrumb className="w-full min-w-0">
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink asChild>
                <Link to="/operational/practices">Practices</Link>
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>{practice.name}</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
      ) : null}

      <div data-slug={practice.orgSlug}>
        <h1 className="text-2xl font-semibold tracking-tight">{practice.name}</h1>
      </div>

      <OpsMetricStrip signals={signals} loading={loading} />

      <OpsAttentionPanel items={signals.attention} variant="full" onSelect={onAttentionSelect} />

      <OpsSection
        ref={locationsSectionRef}
        id="section-locations"
        title="Locations"
        description="Locations owned by this practice."
        count={signals.counts.locations}
        stats={
          <>
            <span>
              {signals.counts.locations} location{signals.counts.locations === 1 ? '' : 's'}
            </span>
            <span>{siteCards.filter((c) => c.signals.worst != null).length} with open items</span>
          </>
        }
      >
        <div className="mb-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {siteCards.map(({ loc, signals: locSignals, rentContracts }) => (
            <LocationSummaryCard
              key={loc.slug}
              location={loc}
              signals={locSignals}
              rentContracts={rentContracts}
              hideOwnerLink
              loading={loading}
            />
          ))}
        </div>
        <OperationalLocationList context={context} />
      </OpsSection>

      <OpsSection
        id="section-operating-units"
        title="Operating units"
        description="Non-overlapping partitions of this practice’s locations for IWMS and VCP Planner."
        count={
          (unitsQuery.data ?? []).filter((u) => u.ownerOrgSlug === practice.orgSlug).length
        }
      >
        <OperationalOperatingUnitsList ownerPracticeSlug={practice.orgSlug} />
      </OpsSection>

      <OpsSection
        id="section-location-tags"
        title="Location tags"
        description="Overlapping labels for filtering this practice’s locations. Tags are not reconciling rollups."
        count={(tagsQuery.data ?? []).filter((t) => t.ownerOrgSlug === practice.orgSlug).length}
      >
        <OperationalLocationTagsList ownerPracticeSlug={practice.orgSlug} />
      </OpsSection>

      <OpsSection
        ref={contractsSectionRef}
        id="section-contracts"
        title="Contracts"
        description="Vendor agreements scoped to this practice."
        count={signals.counts.contracts}
        stats={
          <>
            <span>
              Run-rate{' '}
              <span className="text-foreground font-medium tabular-nums">
                {formatUsdCompactFromCents(signals.annualSpendCents)}
              </span>
              /yr
            </span>
            <span>{signals.expiring.contracts90} ending in 90d</span>
            <span>{signals.expiring.noticeWindows30} notice windows in 30d</span>
            <span>{autoRenewCount} auto-renew</span>
          </>
        }
        previewItems={contractPreview}
      >
        <VendorContractList context={context} />
      </OpsSection>

      <OpsSection
        ref={licensesSectionRef}
        id="section-licenses"
        title="Licenses"
        description="Business and facility licenses for this practice."
        count={signals.counts.licenses}
        stats={
          <>
            <span>
              {licensePreview.filter((i) => i.severity === 'critical').length} expired / critical
            </span>
            <span>
              {
                licensePreview.filter(
                  (i) => i.daysUntil != null && i.daysUntil >= 0 && i.daysUntil <= 30,
                ).length
              }{' '}
              due in 30d
            </span>
            <span>{signals.expiring.licenses90} within 90d</span>
          </>
        }
        previewItems={licensePreview}
      >
        <OpsLicenseList context={context} />
      </OpsSection>

      <OpsSection
        ref={equipmentSectionRef}
        id="section-equipment"
        title="Equipment"
        description="Audiology and business equipment owned by this practice."
        count={signals.counts.equipment}
        stats={
          <>
            <span>
              {audiologyCount} audiology · {businessCount} business
            </span>
            <span>
              Value{' '}
              <span className="text-foreground font-medium tabular-nums">
                {formatUsdCompactFromCents(signals.assetValueCents)}
              </span>
            </span>
            <span>{signals.equipmentReadiness.calibrationOverdue} cal overdue</span>
            <span>{signals.equipmentReadiness.calibrationDue30} cal due 30d</span>
            <span>{signals.equipmentReadiness.warranty90} warranty 90d</span>
          </>
        }
        previewItems={equipmentPreview}
      >
        <EquipmentManagementView context={context} embedded />
      </OpsSection>

      <OpsSection
        id="section-documents"
        title="Documents"
        description="Org-registry documents for this practice."
        defaultOpen
      >
        <PracticeDocumentsView ownerPracticeSlug={practice.orgSlug} />
      </OpsSection>

      <OpsSection
        id="section-profile"
        title="Practice profile"
        description="Legal names, tax ID, HQ address, and owner contacts."
        defaultOpen={false}
      >
        <OrgProfileForm ownerPracticeSlug={practice.orgSlug} />
      </OpsSection>
    </div>
  )
}
