# Financial month-to-date — operations

Audience: practice managers, finance, and platform operators who use the dashboards. Metric definitions and guards live in [Financial month-to-date — architecture](./financial-month-to-date-architecture.md).

---

## What the three headline numbers mean

**Invoiced** is what was billed this month through today, using Suno’s service date on the invoice (the calendar day Suno stored, not the Chicago clock of midnight UTC). **Delivered** is what was actually given to the patient this month through today — a hearing aid or accessory with a delivery stamp on that same calendar day, before tax: a device on its delivery date, a completed visit on its visit date (the scheduled day when the visit date is blank), or a service with no visit once that day has passed. **Collected** is cash in (payments minus refunds) on the payment calendar day through today, on live sales only — not draft or canceled invoices. Each clinic’s time zone chooses which month and what “today” is.

The Collected card also shows two smaller totals that are **not** inside the headline, to the right of the big number: **on Draft** and **Refunded**. **on Draft** is cash already taken on sales that are still Draft in Suno (hearing-aid deposits on an open sale). That is not the undelivered-devices worklist: billed devices with no delivery stamp already sit in Collected. **Refunded** is cash returned this month on live sales — the dollars already taken out of Collected. When you can see patient data, each dollar amount opens that list. Sessions that cannot see PHI keep the two dollar lines and do not get the links.

Those two lines use the sale’s **status right now**. When a draft sale is completed, the deposit leaves Draft-sale payments and appears in Collected on the original payment day. The three numbers still add to the same gross; they are not a fixed split for the month.

Those three cards will not match, and that is not a sync error. A pair of aids invoiced in August and delivered in September shows up as August invoiced dollars and September delivered revenue. Completed sales that insurance has not paid yet sit in invoiced vs collected, not in the billing queue.

Each card has a help control that opens a short description of what that number includes. Under the dollar figure, a compact chart shows that day’s amount as a bar and the running total as a line. Hover or tap a day to read the amounts. Chart clicks do not open the invoice list.

When you can see patient data, a **View invoices** link on each card opens a ledger of the invoices (or unattributed payments) that fed that card this month. On Collected, the **on Draft** and **Refunded** dollar amounts open those lists. Rows per page includes **All**, which loads every invoice that fed that card this month (or every billing-queue invoice) in one page. **Download CSV** saves that full list, not just the page you are looking at. The Invoice column is the Suno invoice number (or payment number when there is no invoice) — never an internal slug. Service date is the invoice’s Suno service date, even on the delivered and collected lists. Expanding Lines shows each line’s description and amount; on Collected, Draft-sale payments, and Refunds the expand control says payments. The dollar on each row is only this month’s contribution to that card, not the invoice’s lifetime balance. Extra columns show this month’s payments and adjustments on the same invoice. On Draft-sale payments and Refunds, **Payments (this month)** is inbound cash on that sale this month — not a signed net, and not the refund outflow on This card. Sessions that cannot see PHI keep the money cards and charts and do not get the link.

The same **View invoices** link sits under **Upcoming invoiced** and **Billing queue**. Upcoming invoiced is later-this-month billed sales after today — not the Invoiced card. Billing queue is every sale still ready to bill or in billing — not this month’s invoiced card, and not unpaid completed sales. The dollar on each upcoming or queue row is the invoice’s line total. Those two lists can overlap each other and can overlap upcoming opportunity visits; they are not three slices of the same dollars.

Later-this-month deliveries, payments, and adjustments drop off the cards and are **not** listed on Forecast. Only later invoices move there.

**Net delivered** on the location table is this month’s delivered plus this month’s adjustments — not write-offs on these deliveries. A September write-off can sit on an August delivery; the two buckets are independent.

**Unverified delivered** is a small bucket of non-device lines (warranty repairs, shipping fees) that have no visit and whose service date has already passed. **Adjustments** are write-offs and similar, shown separately from cash.

**Unattributed** is money whose invoice (or payment) has no clinic on it. It is a real row, not a rounding remainder.

The location table is nested the same way as the Value Creation Plan: practice, then operating unit, then clinic. Expanding a practice or unit shows the clinics that belong there. Dollar amounts on a parent row are the sum of the clinics underneath. On a practice dashboard the tree usually starts at that practice. On a portfolio dashboard you see each practice (and its units) under the network total.

On the portfolio dashboard, the filter icon on the right of a practice name opens that practice’s month-to-date numbers on the same page (the address bar gains `practiceSlug`). Invoice and appointment links stay in that practice. **All practices** returns to the network total. This is not the practice-home dashboard; Network users stay on the portfolio page. Switching to a different practice means going back, then using the filter again. Triage worklists are still the full portfolio.

---

## Why Collected does not match Suno’s Payments report

Suno’s Payments report is gross cash (Payment rows only), including draft sales, through this afternoon. Collected is payments minus refunds on live sales, through the last billing file.

**Collected + Refunds (already subtracted) + Draft-sale payments** is the closest comparison. What is still left is usually today’s card charges that have not landed in the nightly payment file yet (the timestamp under the title). Canceled-sale cash is omitted from all three and is not listed separately. Write-offs are Adjustments, not this report.

Suno’s Date column is the payment day. The invoice lists still show the sale’s service date. Matching row by row on that date will fail even when the dollars match.

---

## Why this page does not match the VCP Planner

The Value Creation Plan looks at finished months from a nightly snapshot. Two clocks decide that. A sale's month is the calendar day Suno stored on the invoice (stored at midnight UTC, so it never shifts to a neighboring day). A month counts as finished only after it has ended in Central time (America/Chicago). This page looks at the month you are still in, through today, from live billing rows. Clinic time zones choose the month and “today”; Suno service, payment, adjustment, and delivery stamps use that calendar day. Both pages count a sale's dollars the same way: the line amounts that are still active on an invoice that is not a draft or canceled. A removed line counts on neither page. Diffing the two to the cent will always fail, because the months and the as-of moment differ. Use each page for what it measures.

Reporting hours on a clinic are VCP capacity. They do not start or end this month’s dollars.

---

## Freshness

The timestamp under the title is when billing last landed. Prefer the nightly sale / line-item file time when it is newer than the last HTTP harvest. A harvest that looks fresh while files are still importing is why both stamps exist.

---

## Forecast

**Upcoming opportunity visits** are still-upcoming visits this month that Suno marked as an opportunity, plus upcoming visits whose appointment type is mapped in Quiver as Testing or Test and Fit. A “not opportunity” mark in Suno is ignored when the type is one of those two. Canceled and rescheduled visits are omitted; draft stays in. The Forecast card counts them by clinic. When you can see patient data, **View appointments** opens the visit list. Sessions that cannot see PHI keep the clinic counts and do not get the link. This is a count of visits, not patients, and it is not the VCP show rate. Show rate counts patients whose testing appointment is already past. Both use the same rule for what a testing appointment is.

**Upcoming invoiced** is billed sales whose service date is still this month, after today. When you can see patient data, **View invoices** opens that list. It can overlap the billing queue and upcoming opportunity visits. Later deliveries, payments, and adjustments are not forecasted.

**Billing queue** is sales still sitting in Suno as ready to bill or in billing. It is not “unpaid.” A finished sale with an insurance balance belongs in collected vs invoiced. When you can see patient data, **View invoices** opens that queue as a ledger. Sessions that cannot see PHI keep the clinic counts and amounts and do not get the link.

---

## What each worklist is asking someone to fix

Open **Operational → Triage worklists**. The same `financial.dashboard.practice` / `financial.dashboard.portfolio` keys that unlock the money dashboards unlock this page; there is no separate Feature Access row. Worklists list patients and link out to Suno. Investors and other sessions that cannot see PHI do not get the nav item (they still get the money cards).

1. **Undelivered devices** — billed this month, no delivery stamp. Close the delivery in Suno or correct the invoice.
2. **Stuck appointments** — the scheduled day has ended and the visit is still confirmed, unconfirmed, arrived, or ready. Complete, cancel, or no-show it. Rescheduled visits are not stuck; they have a new appointment. The list shows that scheduled day and appointment type, and can be sorted or filtered (patient, location, type, status, day).
3. **Missing serial** — a delivered hearing aid or cochlear line with no serial on the sale. If the patient device record already has a serial, copy it across.

---

## Who sees which dollars

Practice managers, providers, and PCCs with `financial.dashboard.practice` see the practice view, including collected cash. Unit-scoped managers see only their granted clinics; the practice total on that screen is the sum of those clinics. A provider whose membership is nonclinical **none** is denied the dashboard (same gate as planner actuals) — the default-on feature key is not a substitute for a practice-wide or unit grant. Org admins with `financial.dashboard.portfolio` see the portfolio view.

---

## Platform status findings

Platform status (`/admin/status`) and `get_platform_status` reuse the same freshness calculation (`latest` of file-feed billing import and HTTP harvest) and surface this finding code:

- `financial_data_stale` (warning) — an active practice with an EHR connection has billing freshness older than 48 hours.
