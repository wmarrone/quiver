import {
  formatBillingCents,
  formatBillingDate,
} from '@/components/clinicalReview/billingFormatters'
import { useCdrLineItems } from '@/hooks/useCdrInvoices'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

const EXPAND_PAGE_SIZE = 100

export function InvoiceLineItemsExpand({
  invoiceSlug,
  lineItemsListPath = '/clinical-review/line-items',
}: {
  invoiceSlug: string
  lineItemsListPath?: string
}) {
  const [page, setPage] = useState(1)
  useEffect(() => {
    setPage(1)
  }, [invoiceSlug])

  const linesQuery = useCdrLineItems({ invoiceSlug, page, limit: EXPAND_PAGE_SIZE }, true)

  if (linesQuery.isLoading) {
    return <p className="text-muted-foreground px-4 py-3 text-sm">Loading line items…</p>
  }
  if (linesQuery.isError) {
    return (
      <p className="text-destructive px-4 py-3 text-sm" role="alert">
        Failed to load line items.
      </p>
    )
  }

  const lines = linesQuery.data?.items ?? []
  const total = linesQuery.data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / EXPAND_PAGE_SIZE))
  if (total === 0) {
    return <p className="text-muted-foreground px-4 py-3 text-sm">No line items on this invoice.</p>
  }

  const listHref = `${lineItemsListPath}?invoice=${encodeURIComponent(invoiceSlug)}`

  return (
    <div className="px-4 py-3">
      <Table accessibleName={`Line items for invoice ${invoiceSlug}`}>
        <TableHeader>
          <TableRow>
            <TableHead>CPT</TableHead>
            <TableHead>Item</TableHead>
            <TableHead>Qty</TableHead>
            <TableHead>Serial</TableHead>
            <TableHead>Tier</TableHead>
            <TableHead>Referral</TableHead>
            <TableHead>Sub-referral</TableHead>
            <TableHead>Delivered</TableHead>
            <TableHead>Returned</TableHead>
            <TableHead>Exchanged</TableHead>
            <TableHead className="text-right">Unit</TableHead>
            <TableHead className="text-right">Tax</TableHead>
            <TableHead className="text-right">Cost</TableHead>
            <TableHead className="text-right">Paid</TableHead>
            <TableHead className="text-right">Line total</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.map((line) => (
            <TableRow key={line.slug}>
              <TableCell className="font-mono text-xs">{line.cptCode ?? '—'}</TableCell>
              <TableCell className="text-sm">{line.description ?? '—'}</TableCell>
              <TableCell className="text-sm">{line.quantity ?? '—'}</TableCell>
              <TableCell className="font-mono text-xs">{line.serialNumber ?? '—'}</TableCell>
              <TableCell className="text-sm">{line.tier ?? '—'}</TableCell>
              <TableCell className="text-sm">{line.referralSource ?? '—'}</TableCell>
              <TableCell className="text-sm">{line.subReferralSource ?? '—'}</TableCell>
              <TableCell className="whitespace-nowrap text-xs">
                {formatBillingDate(line.deliveredAt)}
              </TableCell>
              <TableCell className="whitespace-nowrap text-xs">
                {formatBillingDate(line.returnedAt)}
              </TableCell>
              <TableCell className="whitespace-nowrap text-xs">
                {formatBillingDate(line.exchangedAt)}
              </TableCell>
              <TableCell className="text-right text-sm">
                {formatBillingCents(line.unitAmountCents)}
              </TableCell>
              <TableCell className="text-right text-sm">
                {formatBillingCents(line.lineTaxCents)}
              </TableCell>
              <TableCell className="text-right text-sm">
                {formatBillingCents(line.costCents)}
              </TableCell>
              <TableCell className="text-right text-sm">
                {formatBillingCents(line.lineAmountPaidCents)}
              </TableCell>
              <TableCell className="text-right text-sm">
                {formatBillingCents(line.totalAmountCents)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {total > EXPAND_PAGE_SIZE ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p className="text-muted-foreground text-sm">
            Showing {lines.length} of {total} line items · Page {page} of {pageCount}.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page >= pageCount}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
          <Link className="text-primary text-sm hover:underline" to={listHref}>
            View all on Line items
          </Link>
        </div>
      ) : null}
    </div>
  )
}
