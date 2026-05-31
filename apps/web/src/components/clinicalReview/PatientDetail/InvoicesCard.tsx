import { RawPayloadTrigger } from '@/components/clinicalReview/PatientDetail/RawPayloadTrigger'
import type { CdrPatientDetailResponse } from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { ChevronDown } from 'lucide-react'
import { Fragment, useState } from 'react'

function formatDate(iso: string | null): string {
  if (iso == null) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString()
}

function formatCents(cents: string | null): string {
  if (cents == null) return '—'
  const value = Number.parseInt(cents, 10)
  if (!Number.isFinite(value)) return '—'
  return new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }).format(
    value / 100,
  )
}

export function InvoicesCard({ data }: { data: CdrPatientDetailResponse }) {
  const [openSlug, setOpenSlug] = useState<string | null>(null)

  return (
    <Card>
      <CardHeader>
        <CardTitle>Invoices</CardTitle>
      </CardHeader>
      <CardContent>
        {data.invoices.length === 0 ? (
          <p className="text-muted-foreground text-sm">No invoices on file.</p>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8" />
                  <TableHead>Service date</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Lines</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="w-[7rem] text-right">Source</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.invoices.map((invoice) => {
                  const expanded = openSlug === invoice.slug
                  return (
                    <Fragment key={invoice.slug}>
                      <TableRow>
                        <TableCell>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-7"
                            aria-expanded={expanded}
                            onClick={() => setOpenSlug(expanded ? null : invoice.slug)}
                          >
                            <ChevronDown
                              className={`size-4 transition-transform ${expanded ? 'rotate-180' : ''}`}
                            />
                          </Button>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs">
                          {formatDate(invoice.issuedAt)}
                        </TableCell>
                        <TableCell>
                          {invoice.status != null ? (
                            <Badge variant="outline">{invoice.status}</Badge>
                          ) : (
                            '—'
                          )}
                        </TableCell>
                        <TableCell className="text-sm">{invoice.lineItems.length}</TableCell>
                        <TableCell className="text-right text-sm">
                          {formatCents(invoice.totalAmountCents)}
                        </TableCell>
                        <TableCell className="text-right">
                          <RawPayloadTrigger
                            title="Invoice raw payload"
                            recordLabel={`Invoice ${invoice.slug}`}
                            rawPayloadAccess={data.rawPayloadAccess}
                            latestCapture={invoice.latestCapture}
                          />
                        </TableCell>
                      </TableRow>
                      {expanded ? (
                        <TableRow
                          key={`${invoice.slug}-lines`}
                          className="bg-muted/30 hover:bg-muted/30"
                        >
                          <TableCell colSpan={6} className="p-0">
                            <div className="px-4 py-3">
                              <Table>
                                <TableHeader>
                                  <TableRow>
                                    <TableHead>Item</TableHead>
                                    <TableHead>Qty</TableHead>
                                    <TableHead className="text-right">Unit</TableHead>
                                    <TableHead className="text-right">Line total</TableHead>
                                  </TableRow>
                                </TableHeader>
                                <TableBody>
                                  {invoice.lineItems.map((line) => (
                                    <TableRow key={line.slug}>
                                      <TableCell className="text-sm">
                                        {line.description ?? '—'}
                                      </TableCell>
                                      <TableCell className="text-sm">
                                        {line.quantity ?? '—'}
                                      </TableCell>
                                      <TableCell className="text-right text-sm">
                                        {formatCents(line.unitAmountCents)}
                                      </TableCell>
                                      <TableCell className="text-right text-sm">
                                        {formatCents(line.totalAmountCents)}
                                      </TableCell>
                                    </TableRow>
                                  ))}
                                </TableBody>
                              </Table>
                            </div>
                          </TableCell>
                        </TableRow>
                      ) : null}
                    </Fragment>
                  )
                })}
              </TableBody>
            </Table>
            {data.invoices.length >= 50 ? (
              <p className="text-muted-foreground mt-3 text-xs">Showing 50 most recent invoices.</p>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  )
}
