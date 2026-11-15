import { describe, expect, it } from 'vitest'
import { FINANCIAL_KPI_HELP, kpiHelp } from '../helpText'

const INVOICED = `Invoiced is the sum of invoice line amounts whose **service date** (Suno calendar day on \`issued_at\`) falls in this month through today. The clinic time zone chooses which calendar month and what “today” is; Unattributed uses America/Chicago. The stamp itself is the UTC calendar date Suno stored, not the Chicago wall-clock of midnight UTC.

Later service dates still in this month are on Forecast (Upcoming invoiced), not on this card.

Draft and canceled invoices are omitted. This is not delivered, and it is not cash.

A pair of aids invoiced in August and delivered in September is August invoiced dollars and September delivered revenue. The three cards are not expected to match.`

const DELIVERED = `**Hearing aids, accessories, supplies, and cochlear implants** count when they have a delivery stamp (\`delivered_at\`) on a UTC calendar date in this month through today. Dollars are before tax. Return dollars are not in this number until the export check. A billed device with no delivery stamp is not in this number — it is on the undelivered-devices worklist.

**Services and fees** on a completed visit count on the visit date, or on the scheduled day when the visit date is blank, through today. Arrived or ready is not complete. The visit’s end time is not used.

**Unverified** is a small bucket of non-device lines with no visit whose service date has already passed. It is included in Delivered and shown as its own subtotal under the cards, including returns of those same lines.

**Delivered, after adjustments** on the location table is this month's delivered plus this month's adjustments — not write-offs on these deliveries. A September write-off can sit on an August delivery; the two buckets are independent.`

const COLLECTED = `Collected sums payments and credit payments as positive and refunds as negative, using the payment date (\`paid_at\`), read as a UTC calendar date, through today. Location comes from the payment, or the invoice if the payment has none. Draft and canceled sales are omitted from this headline.

**Draft-sale payments** on this card is cash already taken on sales that are still Draft — not the undelivered-devices worklist. Those dollars are not inside Collected. When the sale is completed, they leave that line and appear in Collected on the original payment day.

**Refunds (already subtracted)** is cash returned this month on live sales. Adding it back does not increase Collected; it is already netted out.

Closest comparison to Suno's Payments report is Collected + Refunds + Draft-sale payments. What is still left is usually cash that has not landed in the nightly billing file yet (see the timestamp under the title). Canceled-sale cash is not listed separately.

**Adjustments** (write-offs and similar) are shown separately under the cards. They are not folded into this cash number.

A completed sale with an unpaid balance is not in the billing queue. It still counts in Invoiced (before tax) and is unpaid in Collected (which includes tax), so the gap between those two is not the unpaid balance.`

describe('financial KPI help', () => {
  it('keeps the three converted bodies and nothing else', () => {
    expect(FINANCIAL_KPI_HELP['financial.invoiced']).toEqual({
      title: 'What Invoiced includes',
      text: INVOICED,
    })
    expect(INVOICED.split('\n\n')).toHaveLength(4)
    expect(FINANCIAL_KPI_HELP['financial.delivered']).toEqual({
      title: 'What Delivered includes',
      text: DELIVERED,
    })
    expect(DELIVERED.split('\n\n')).toHaveLength(4)
    expect(FINANCIAL_KPI_HELP['financial.collected']).toEqual({
      title: 'What Collected includes',
      text: COLLECTED,
    })
    expect(COLLECTED.split('\n\n')).toHaveLength(6)
    expect(kpiHelp('vcp.revenue-cents')).toBeNull()
    expect(kpiHelp('financial.invoiced')?.text).toContain('issued_at')
    expect(kpiHelp('financial.delivered')?.text).toContain('delivered_at')
    expect(kpiHelp('financial.collected')?.text).toContain('paid_at')
  })
})
