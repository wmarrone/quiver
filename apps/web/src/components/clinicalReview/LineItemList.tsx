import {
  formatBillingCents,
  formatBillingDate,
} from '@/components/clinicalReview/billingFormatters'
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
import { Link } from 'react-router-dom'
import { useEffect, useState } from 'react'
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
      <p className="text-destructive text-sm" role="alert">
        Failed to load line items.
      </p>
    )
  }

  const rows = listQuery.data?.items ?? []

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
          placeholder="Description, CPT, patient…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Patient</TableHead>
            <TableHead>Invoice date</TableHead>
            <TableHead>Clinic</TableHead>
            <TableHead>CPT</TableHead>
            <TableHead>Description</TableHead>
            <TableHead className="text-right">Tax</TableHead>
            <TableHead className="text-right">Cost</TableHead>
            <TableHead className="text-right">Paid</TableHead>
            <TableHead className="text-right">Line total</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={9} className="text-muted-foreground text-center">
                No line items found.
              </TableCell>
            </TableRow>
          ) : (
            rows.map((row) => (
              <TableRow key={row.slug}>
                <TableCell>
                  <Link
                    className="text-primary hover:underline"
                    to={`${basePath}/${encodeURIComponent(row.patient.slug)}`}
                  >
                    {row.patient.displayFullName ?? row.patient.ehrId ?? row.patient.slug}
                  </Link>
                </TableCell>
                <TableCell className="whitespace-nowrap text-xs">
                  {formatBillingDate(row.invoice.issuedAt)}
                </TableCell>
                <TableCell className="text-sm">
                  {row.invoice.location?.name ?? row.invoice.clinicName ?? '—'}
                </TableCell>
                <TableCell className="font-mono text-xs">{row.cptCode ?? '—'}</TableCell>
                <TableCell className="text-sm">{row.description ?? '—'}</TableCell>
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
            ))
          )}
        </TableBody>
      </Table>
    </div>
  )
}
