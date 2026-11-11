import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@quiver/core-ui/components/ui/tooltip'
import { definitionById, FINANCIAL_KPI_ENTRY_IDS } from '@quiver/definitions'
import type { FinancialKpiLedgerKind } from '@quiver/types'
import { CircleHelp } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

export type FinancialKpiMetric = FinancialKpiLedgerKind

const KPI_HELP: Record<FinancialKpiMetric, { title: string; summary: string; body: ReactNode }> = {
  invoiced: {
    title: 'What Invoiced includes',
    summary: definitionById(FINANCIAL_KPI_ENTRY_IDS.invoiced).plainLanguage,
    body: (
      <>
        <p>
          Invoiced is the sum of invoice line amounts whose{' '}
          <strong className="text-foreground">service date</strong> (Suno calendar day on{' '}
          <code>issued_at</code>) falls in this month through today. The clinic time zone chooses
          which calendar month and what “today” is; Unattributed uses America/Chicago. The stamp
          itself is the UTC calendar date Suno stored, not the Chicago wall-clock of midnight UTC.
        </p>
        <p>
          Later service dates still in this month are on Forecast (Upcoming invoiced), not on this
          card.
        </p>
        <p>Draft and canceled invoices are omitted. This is not delivered, and it is not cash.</p>
        <p>
          A pair of aids invoiced in August and delivered in September is August invoiced dollars
          and September delivered revenue. The three cards are not expected to match.
        </p>
      </>
    ),
  },
  delivered: {
    title: 'What Delivered includes',
    summary: definitionById(FINANCIAL_KPI_ENTRY_IDS.delivered).plainLanguage,
    body: (
      <>
        <p>
          <strong className="text-foreground">
            Hearing aids, accessories, supplies, and cochlear implants
          </strong>{' '}
          count when they have a delivery stamp (<code>delivered_at</code>) on a UTC calendar date
          in this month through today. Dollars are before tax. Return dollars are not in this number
          until the export check. A billed device with no delivery stamp is not in this number — it
          is on the undelivered-devices worklist.
        </p>
        <p>
          <strong className="text-foreground">Services and fees</strong> on a completed visit count
          on the visit date, or on the scheduled day when the visit date is blank, through today.
          Arrived or ready is not complete. The visit’s end time is not used.
        </p>
        <p>
          <strong className="text-foreground">Unverified</strong> is a small bucket of non-device
          lines with no visit whose service date has already passed. It is included in Delivered and
          shown as its own subtotal under the cards, including returns of those same lines.
        </p>
        <p>
          <strong className="text-foreground">Delivered, after adjustments</strong> on the location
          table is this month&apos;s delivered plus this month&apos;s adjustments — not write-offs
          on these deliveries. A September write-off can sit on an August delivery; the two buckets
          are independent.
        </p>
      </>
    ),
  },
  collected: {
    title: 'What Collected includes',
    summary: definitionById(FINANCIAL_KPI_ENTRY_IDS.collected).plainLanguage,
    body: (
      <>
        <p>
          Collected sums payments and credit payments as positive and refunds as negative, using the
          payment date (<code>paid_at</code>), read as a UTC calendar date, through today. Location
          comes from the payment, or the invoice if the payment has none. Draft and canceled sales
          are omitted from this headline.
        </p>
        <p>
          <strong className="text-foreground">Draft-sale payments</strong> on this card is cash
          already taken on sales that are still Draft — not the undelivered-devices worklist. Those
          dollars are not inside Collected. When the sale is completed, they leave that line and
          appear in Collected on the original payment day.
        </p>
        <p>
          <strong className="text-foreground">Refunds (already subtracted)</strong> is cash returned
          this month on live sales. Adding it back does not increase Collected; it is already netted
          out.
        </p>
        <p>
          Closest comparison to Suno&apos;s Payments report is Collected + Refunds + Draft-sale
          payments. What is still left is usually cash that has not landed in the nightly billing
          file yet (see the timestamp under the title). Canceled-sale cash is not listed separately.
        </p>
        <p>
          <strong className="text-foreground">Adjustments</strong> (write-offs and similar) are
          shown separately under the cards. They are not folded into this cash number.
        </p>
        <p>
          A completed sale with an unpaid balance is not in the billing queue. It still counts in
          Invoiced (before tax) and is unpaid in Collected (which includes tax), so the gap between
          those two is not the unpaid balance.
        </p>
      </>
    ),
  },
}

export function FinancialKpiHelp({ metric }: { metric: FinancialKpiMetric }) {
  const [open, setOpen] = useState(false)
  const copy = KPI_HELP[metric]

  return (
    <>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="text-muted-foreground size-6 shrink-0"
              onClick={() => setOpen(true)}
              aria-label={copy.title}
            >
              <CircleHelp className="size-3.5" aria-hidden />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{copy.title}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[min(90vh,640px)] min-h-0 min-w-0 max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
          <DialogHeader className="min-w-0 shrink-0 space-y-2 px-6 pt-6">
            <DialogTitle>{copy.title}</DialogTitle>
            <DialogDescription className="wrap-break-word text-pretty">
              {copy.summary}
            </DialogDescription>
          </DialogHeader>
          <div className="text-muted-foreground min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden px-6 pb-4 text-sm leading-relaxed">
            {copy.body}
            <p>
              <Link className="underline" to={`/definitions#${FINANCIAL_KPI_ENTRY_IDS[metric]}`}>
                Full definition
              </Link>
            </p>
          </div>
          <DialogFooter showCloseButton className="mx-0 mb-0 shrink-0 border-t px-6 pb-6 pt-4" />
        </DialogContent>
      </Dialog>
    </>
  )
}
