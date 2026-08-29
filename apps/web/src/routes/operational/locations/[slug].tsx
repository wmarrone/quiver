import { LocationForm } from '@/components/locations/LocationForm'
import { DocumentsPanel } from '@/components/operational/DocumentsPanel'
import { ExternalCredentialsPanel } from '@/components/operational/ExternalCredentialsPanel'
import { EquipmentManagementView } from '@/components/operational/EquipmentManagementView'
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
import { useDocumentsForHost } from '@/hooks/useDocuments'
import { useEquipmentList } from '@/hooks/useEquipment'
import { useLocationGet, useLocationsList } from '@/hooks/useLocations'
import { useOpsLicensesList } from '@/hooks/useOpsLicenses'
import { useVendorContractsList } from '@/hooks/useVendorContracts'
import {
  CLINIC_TYPE_BY_KEY,
  DOCUMENT_TYPE_BY_KEY,
  LOCATION_TENURE_BY_KEY,
  OPERATING_SCHEDULE_BY_KEY,
  OPERATIONAL_STATUS_BY_KEY,
  formatOrgNameWithEhrBinding,
} from '@quiver/types'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@quiver/core-ui/components/ui/breadcrumb'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { useMemo, useRef, useState, type RefObject } from 'react'
import { Link, useParams } from 'react-router-dom'

function labelOrDash(key: string | null, lookup: ReadonlyMap<string, { name: string }>): string {
  if (key == null) return '—'
  return lookup.get(key)?.name ?? key
}

export default function OperationalLocationDetailRoute() {
  const { slug: rawSlug } = useParams<{ slug: string }>()
  const slug = rawSlug != null ? decodeURIComponent(rawSlug) : ''
  const locationQuery = useLocationGet(slug.length > 0 ? slug : undefined)
  const docsQuery = useDocumentsForHost('location', slug.length > 0 ? slug : undefined)
  const locationsQuery = useLocationsList({ includeDeactivated: false })
  const contractsQuery = useVendorContractsList({})
  const licensesQuery = useOpsLicensesList({})
  const equipmentQuery = useEquipmentList({})
  const [editOpen, setEditOpen] = useState(false)
  const [docsOpen, setDocsOpen] = useState(false)
  const [credsOpen, setCredsOpen] = useState(false)

  const loc = locationQuery.data

  const input = useMemo(
    () => ({
      locations: locationsQuery.data ?? (loc != null ? [loc] : []),
      contracts: contractsQuery.data ?? [],
      licenses: licensesQuery.data ?? [],
      equipment: equipmentQuery.data ?? [],
    }),
    [locationsQuery.data, contractsQuery.data, licensesQuery.data, equipmentQuery.data, loc],
  )

  const context = loc != null ? { practiceSlug: loc.ownerOrgSlug, locationSlug: loc.slug } : {}

  const signals = useMemo(
    () => (loc != null ? buildOpsSignals(input, context) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [input, loc?.slug, loc?.ownerOrgSlug],
  )

  const contractsSectionRef = useRef<OpsSectionHandle>(null)
  const licensesSectionRef = useRef<OpsSectionHandle>(null)
  const equipmentSectionRef = useRef<OpsSectionHandle>(null)

  function focusSection(section: AttentionSection) {
    if (section === 'locations') {
      document.getElementById('section-facilities')?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      })
      return
    }
    const map: Record<
      Exclude<AttentionSection, 'locations'>,
      RefObject<OpsSectionHandle | null>
    > = {
      contracts: contractsSectionRef,
      licenses: licensesSectionRef,
      equipment: equipmentSectionRef,
    }
    map[section].current?.expandAndScroll()
  }

  function onAttentionSelect(item: AttentionItem) {
    focusSection(item.section)
  }

  if (locationQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (locationQuery.isError || loc == null || signals == null) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Failed to load location.
      </p>
    )
  }

  const address = [loc.addressLine1, loc.addressLine2, loc.city, loc.state, loc.postalCode]
    .filter((p) => p != null && p.trim().length > 0)
    .join(', ')

  const loading = contractsQuery.isLoading || licensesQuery.isLoading || equipmentQuery.isLoading

  const documents = docsQuery.data ?? []

  return (
    <div className="flex w-full min-w-0 flex-col gap-6">
      <Breadcrumb className="w-full min-w-0">
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link to="/operational/locations">Locations</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{loc.name}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div data-slug={loc.slug}>
          <h1 className="text-2xl font-semibold tracking-tight">{loc.name}</h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Owned by{' '}
            <Link
              to={`/operational/practices/${encodeURIComponent(loc.ownerOrgSlug)}`}
              className="text-primary hover:underline"
              data-slug={loc.ownerOrgSlug}
            >
              {formatOrgNameWithEhrBinding({
                name: loc.ownerName,
                ehrSystem: loc.ownerEhrSystem,
                ehrPracticeId: loc.ownerEhrPracticeId,
              })}
            </Link>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => setDocsOpen(true)}>
            Docs{docsQuery.data != null ? ` (${docsQuery.data.length})` : ''}
          </Button>
          <Button type="button" variant="outline" onClick={() => setCredsOpen(true)}>
            Credentials
          </Button>
          <Button type="button" onClick={() => setEditOpen(true)}>
            Edit
          </Button>
        </div>
      </div>

      <OpsMetricStrip signals={signals} loading={loading} />

      <OpsAttentionPanel items={signals.attention} variant="full" onSelect={onAttentionSelect} />

      <Card id="section-facilities" className="scroll-mt-4">
        <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
          <CardTitle className="text-base">Facilities</CardTitle>
          <Button type="button" variant="outline" size="sm" onClick={() => setEditOpen(true)}>
            Edit
          </Button>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground text-sm">Type</dt>
              <dd className="text-sm font-medium capitalize">{loc.type}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-sm">Clinic type</dt>
              <dd className="text-sm font-medium">
                {labelOrDash(loc.clinicType, CLINIC_TYPE_BY_KEY)}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-sm">Ops status</dt>
              <dd className="text-sm font-medium">
                {labelOrDash(loc.operationalStatus, OPERATIONAL_STATUS_BY_KEY)}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-sm">Tenure</dt>
              <dd className="text-sm font-medium">
                {labelOrDash(loc.tenure, LOCATION_TENURE_BY_KEY)}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-sm">Operating schedule</dt>
              <dd className="text-sm font-medium">
                {labelOrDash(loc.operatingSchedule, OPERATING_SCHEDULE_BY_KEY)}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-sm">Square footage</dt>
              <dd className="text-sm font-medium">
                {loc.squareFootage != null ? loc.squareFootage.toLocaleString() : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-sm">Treatment rooms</dt>
              <dd className="text-sm font-medium">
                {loc.treatmentRoomCount != null ? loc.treatmentRoomCount : '—'}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground text-sm">Address</dt>
              <dd className="text-sm font-medium">{address.length > 0 ? address : '—'}</dd>
            </div>
          </dl>
        </CardContent>
      </Card>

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

      <OpsSection
        id="section-documents"
        title="Documents"
        count={documents.length}
        actions={
          <Button type="button" size="sm" onClick={() => setDocsOpen(true)}>
            Upload / manage
          </Button>
        }
        defaultOpen
      >
        {docsQuery.isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : documents.length === 0 ? (
          <p className="text-muted-foreground text-sm">No documents yet.</p>
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Title</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {documents.map((d) => (
                  <TableRow key={d.slug}>
                    <TableCell className="font-medium">{d.title}</TableCell>
                    <TableCell className="text-muted-foreground text-sm">
                      {DOCUMENT_TYPE_BY_KEY.get(d.documentType)?.name ?? d.documentType}
                    </TableCell>
                    <TableCell className="text-muted-foreground text-sm capitalize">
                      {d.status}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </OpsSection>

      <LocationForm
        open={editOpen}
        onOpenChange={setEditOpen}
        location={loc}
        variant="facilities"
      />
      <DocumentsPanel
        hostType="location"
        hostSlug={loc.slug}
        hostLabel={loc.name}
        open={docsOpen}
        onOpenChange={setDocsOpen}
      />
      <ExternalCredentialsPanel
        hostType="location"
        hostSlug={loc.slug}
        hostLabel={loc.name}
        open={credsOpen}
        onOpenChange={setCredsOpen}
      />
    </div>
  )
}
