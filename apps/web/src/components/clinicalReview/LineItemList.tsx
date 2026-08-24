import {
  formatBillingCents,
  formatBillingDate,
} from '@/components/clinicalReview/billingFormatters'
import { CursorListFooter } from '@/components/common/CursorListFooter'
import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import { useCdrLineItems } from '@/hooks/useCdrInvoices'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { ListOrdered } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

type LineItemListProps = {
  basePath?: string
  contextLabel?: string
}

export function LineItemList({ basePath = '/clinical-review', contextLabel }: LineItemListProps) {
  const invoicesBase = `${basePath}/invoices`
  const paymentsBase = `${basePath}/payments`
  const [searchParams] = useSearchParams()
  const lineItemFilter = searchParams.get('lineItem') ?? undefined
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300)
    return () => clearTimeout(t)
  }, [search])

  const listQuery = useCdrLineItems({
    q: debouncedSearch.length > 0 ? debouncedSearch : undefined,
    lineItemSlug: lineItemFilter,
    limit: 50,
  })

  const rows = useMemo(() => listQuery.data?.pages.flatMap((p) => p.items) ?? [], [listQuery.data])

  const filtersActive = debouncedSearch.length > 0 || lineItemFilter != null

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
      <QueryError message="Failed to load line items." onRetry={() => void listQuery.refetch()} />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Line items</h1>
        {contextLabel != null && contextLabel.length > 0 ? (
          <p className="text-muted-foreground font-mono text-sm">{contextLabel}</p>
        ) : null}
      </div>

      <div className="space-y-2 sm:max-w-md">
        <Label htmlFor="line-item-search">Search</Label>
        <Input
          id="line-item-search"
          placeholder="Description, CPT, serial, patient…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon={ListOrdered}
          noFilterMatches={filtersActive}
          title={filtersActive ? 'No line items match' : 'No line items yet'}
          description={
            filtersActive
              ? 'Try changing search or clearing filters.'
              : 'Import billing data from org admin first.'
          }
        />
      ) : (
        <>
          <Table accessibleName="Line items">
            <TableHeader>
              <TableRow>
                <TableHead>Patient</TableHead>
                <TableHead>Invoice date</TableHead>
                <TableHead>Location</TableHead>
                <TableHead>CPT</TableHead>
                <TableHead>Description</TableHead>
                <TableHead>Serial</TableHead>
                <TableHead>Delivered</TableHead>
                <TableHead>Returned</TableHead>
                <TableHead>Exchanged</TableHead>
                <TableHead className="text-right">Tax</TableHead>
                <TableHead className="text-right">Cost</TableHead>
                <TableHead className="text-right">Paid</TableHead>
                <TableHead className="text-right">Line total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.slug}>
                  <TableCell>
                    <Link
                      className="text-primary hover:underline"
                      to={`${basePath}/${encodeURIComponent(row.patient.slug)}`}
                    >
                      {row.patient.displayFullName ?? row.patient.ehrId ?? '—'}
                    </Link>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-xs">
                    {formatBillingDate(row.invoice.issuedAt)}
                  </TableCell>
                  <TableCell className="text-sm">
                    {row.invoice.location?.name ?? row.invoice.clinicName ?? '—'}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{row.cptCode ?? '—'}</TableCell>
                  <TableCell className="max-w-[220px] text-sm">
                    <div className="truncate" title={row.description ?? undefined}>
                      {row.description ?? '—'}
                    </div>
                    {row.tier != null ||
                    row.referralSource != null ||
                    row.subReferralSource != null ? (
                      <div className="text-muted-foreground mt-0.5 truncate text-xs">
                        {[
                          row.tier != null ? `Tier ${row.tier}` : null,
                          row.referralSource,
                          row.subReferralSource,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    ) : null}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{row.serialNumber ?? '—'}</TableCell>
                  <TableCell className="whitespace-nowrap text-xs">
                    {formatBillingDate(row.deliveredAt)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-xs">
                    {formatBillingDate(row.returnedAt)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-xs">
                    {formatBillingDate(row.exchangedAt)}
                  </TableCell>
                  <TableCell className="text-right text-sm">
                    {formatBillingCents(row.lineTaxCents)}
                  </TableCell>
                  <TableCell className="text-right text-sm">
                    {formatBillingCents(row.costCents)}
                  </TableCell>
                  <TableCell className="text-right text-sm">
                    <Link
                      className="text-primary hover:underline"
                      to={`${paymentsBase}?lineItem=${encodeURIComponent(row.slug)}`}
                    >
                      {formatBillingCents(row.lineAmountPaidCents)}
                    </Link>
                  </TableCell>
                  <TableCell className="text-right text-sm">
                    <Link
                      className="text-primary hover:underline"
                      to={`${invoicesBase}/${encodeURIComponent(row.invoice.slug)}`}
                    >
                      {formatBillingCents(row.totalAmountCents)}
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <CursorListFooter
            shownCount={rows.length}
            hasMore={listQuery.hasNextPage === true}
            isFetchingMore={listQuery.isFetchingNextPage}
            onLoadMore={() => void listQuery.fetchNextPage()}
            noun="line items"
          />
        </>
      )}
    </div>
  )
}
