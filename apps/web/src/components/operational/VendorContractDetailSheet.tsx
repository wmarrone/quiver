import { contractTypeName } from '@/components/operational/catalogTypeName'
import { useDocumentsForHost } from '@/hooks/useDocuments'
import { useLocationsList } from '@/hooks/useLocations'
import { useOpsScopePracticesQuery } from '@/hooks/useOpsScopePractices'
import { useVendorsList } from '@/hooks/useVendors'
import { formatUsdFromCents } from '@/lib/format'
import type { VendorContractResponse } from '@quiver/types'
import {
  BILLING_FREQUENCY_BY_KEY,
  CONTRACT_STATUS_BY_KEY,
  INSURANCE_TYPE_BY_KEY,
  OPS_SCOPE_BY_KEY,
} from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@quiver/core-ui/components/ui/sheet'
import { useQuery } from '@tanstack/react-query'
import { useApiClient } from '@/providers/ApiClientProvider'
import { useOrgContext } from '@/hooks/useOrgContext'
import type { ReactNode } from 'react'

type VendorContractDetailSheetProps = {
  contract: VendorContractResponse | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onEdit: (contract: VendorContractResponse) => void
}

function dash(value: string | null | undefined): string {
  const text = value?.trim() ?? ''
  return text.length > 0 ? text : '—'
}

function catalogName(
  key: string | null | undefined,
  byKey: ReadonlyMap<string, { name: string }>,
): string {
  if (key == null || key.length === 0) return '—'
  return byKey.get(key)?.name ?? '—'
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-muted-foreground text-sm">{label}</dt>
      <dd className="wrap-break-word text-sm font-medium">{children}</dd>
    </div>
  )
}

export function VendorContractDetailSheet({
  contract,
  open,
  onOpenChange,
  onEdit,
}: VendorContractDetailSheetProps) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const vendorsQuery = useVendorsList({ includeDeactivated: true })
  const locationsQuery = useLocationsList({ includeDeactivated: true })
  const practicesQuery = useOpsScopePracticesQuery()
  const contactSlug = contract?.contactSlug
  const contactsQuery = useQuery({
    queryKey: ['contacts', { includeDeactivated: true, xOrgContext: xOrgContext ?? null }],
    queryFn: () => client.contacts.list({ includeDeactivated: true }, xOrgContext),
    enabled: open && contactSlug != null && contactSlug.length > 0,
  })
  const documentsQuery = useDocumentsForHost(
    'vendor_contract',
    open && contract != null && contract.deactivatedAt == null ? contract.slug : undefined,
  )

  if (contract == null) return null

  const typeName = contractTypeName(contract.contractType, contract.contractTypeUnknown)
  const vendorName = vendorsQuery.data?.find((vendor) => vendor.slug === contract.vendorSlug)?.name
  const contact = contactsQuery.data?.find((row) => row.slug === contract.contactSlug)
  const locationName = locationsQuery.data?.find(
    (location) => location.slug === contract.locationSlug,
  )?.name
  const locationNames = contract.appliesToLocationSlugs.map(
    (slug) => locationsQuery.data?.find((location) => location.slug === slug)?.name ?? '—',
  )
  const practiceNames = contract.appliesToPracticeSlugs.map(
    (slug) =>
      practicesQuery.data?.practices.find((practice) => practice.orgSlug === slug)?.name ?? '—',
  )
  const deactivated = contract.deactivatedAt != null

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex h-full w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <SheetHeader className="border-border shrink-0 space-y-1 border-b px-6 pb-4 pr-14 pt-6">
          <SheetTitle>{typeName}</SheetTitle>
          <SheetDescription className="sr-only">Read-only contract details</SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4">
          <dl className="grid gap-3 sm:grid-cols-2">
            <Fact label="Owner">
              {contract.scope === 'network' ? 'Network-wide' : dash(contract.ownerName)}
            </Fact>
            <Fact label="Scope">{catalogName(contract.scope, OPS_SCOPE_BY_KEY)}</Fact>
            {contract.scope === 'location' ? (
              <Fact label="Location">{dash(locationName)}</Fact>
            ) : contract.scope === 'network' ? (
              <Fact label="Applies to practices">
                {practiceNames.length > 0 ? practiceNames.join(', ') : 'All practices'}
              </Fact>
            ) : (
              <Fact label="Applies to locations">
                {locationNames.length > 0 ? locationNames.join(', ') : 'All locations'}
              </Fact>
            )}
            <Fact label="Vendor">{dash(vendorName)}</Fact>
            <Fact label="Contract type">{typeName}</Fact>
            {contract.contractType === 'insurance' ? (
              <Fact label="Insurance type">
                {catalogName(contract.insuranceType, INSURANCE_TYPE_BY_KEY)}
              </Fact>
            ) : null}
            <div className="sm:col-span-2">
              <Fact label="Description">
                <span className="whitespace-pre-wrap font-normal">
                  {dash(contract.description)}
                </span>
              </Fact>
            </div>
            <Fact label="Amount">{formatUsdFromCents(contract.amountCents)}</Fact>
            <Fact label="Billing frequency">
              {catalogName(contract.billingFrequency, BILLING_FREQUENCY_BY_KEY)}
            </Fact>
            <Fact label="Start date">{dash(contract.startDate)}</Fact>
            <Fact label="End date">{dash(contract.endDate)}</Fact>
            <Fact label="Renewal date">{dash(contract.renewalDate)}</Fact>
            <Fact label="Auto-renew">{contract.autoRenew ? 'Yes' : 'No'}</Fact>
            <Fact label="Cancellation notice">
              {contract.cancellationNoticeDays != null
                ? `${contract.cancellationNoticeDays} days`
                : '—'}
            </Fact>
            <Fact label="Account number">{dash(contract.accountNumber)}</Fact>
            <Fact label="Contact">{dash(contact?.displayName)}</Fact>
            <Fact label="Portal URL">
              <span className="break-all font-normal">{dash(contract.portalUrl)}</span>
            </Fact>
            <Fact label="Status">{catalogName(contract.status, CONTRACT_STATUS_BY_KEY)}</Fact>
            <div className="sm:col-span-2">
              <Fact label="Notes">
                <span className="whitespace-pre-wrap font-normal">{dash(contract.notes)}</span>
              </Fact>
            </div>
          </dl>

          <div className="mt-6">
            <h2 className="text-sm font-medium">Documents</h2>
            {deactivated ? (
              <p className="text-muted-foreground mt-2 text-sm">
                {contract.documentCount} stored
                {contract.hasPendingDocument ? ', with a pending upload' : ''}. Uploads stay closed
                on a deactivated contract.
              </p>
            ) : documentsQuery.isLoading ? (
              <p className="text-muted-foreground mt-2 text-sm">Loading documents…</p>
            ) : documentsQuery.isError ? (
              <p className="text-destructive mt-2 text-sm" role="alert">
                Could not load documents.
              </p>
            ) : (documentsQuery.data ?? []).length === 0 ? (
              <p className="text-muted-foreground mt-2 text-sm">No documents.</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {(documentsQuery.data ?? []).map((document) => (
                  <li key={document.slug} className="flex items-center gap-2 text-sm">
                    <span>{document.title}</span>
                    {document.status === 'pending' ? (
                      <Badge variant="outline">Pending</Badge>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <SheetFooter className="border-border shrink-0 border-t px-6 py-4">
          <Button type="button" disabled={deactivated} onClick={() => onEdit(contract)}>
            Edit
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
