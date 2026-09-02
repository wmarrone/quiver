# Acquisition CRM — operations (increment 001)

> Audience: platform operators turning the deal spine on in **test**.  
> Related: [Acquisition CRM — architecture](acquisition-crm-architecture.md).

## Flag

Key: **`acquisition.crm`**. Default **off** for every org type and role, including Platform admin.

**Do not enable this in production** until a human release owner says so. Ship on `master` behind the flag.

To use it in test:

1. Open **Feature access**.
2. Grant `acquisition.crm` on the **Network** org (or Investor) that owns the book — not Platform, not a practice, not a Practice Group, not Support Service.
3. Open Quiver in that org context. **Acquisitions** appears under Financial in the portfolio shell.
4. If the grant is off, `/acquisitions` shows **Not found**, the nav item is hidden, and staff `/api/acquisition-deals` returns 404 (not 403). Another org’s deals are also 404.

## Staff flow

1. **Create deal** — codename, legal name, who started it (Lead / Target). Starts in Market Participant, Active.
2. Advance through the columns. Confirm each move.
3. At Qualified / pre-LOI, mark **LOI signed** before advancing.
4. Either click **No ROFRs on this deal** (None path → Due Diligence) or add ROFR rows (Present path → ROFR wait until every row is Waived).
5. Hold, pass/dead (reason required; Revisit is optional), reopen, or **Mark Closed** without changing the column. Entering Close does not set Closed.
6. **Invite Apex** is optional from Lead / Target onward. Copy the link. **Revoke** kills it. Market Participant and Screened refuse.

A deal with no invite can still reach Close.

## Seller flow

The seller opens the magic link on Apex (`/s/…`). They see seller words only. They confirm practice name and primary contact. That submit does not change the stage. After revoke, the link is gone.

A claimed Apex cookie is not gated by the staff `acquisition.crm` flag. Turning the grant off 404s Quiver staff routes; it does not drop an already-open seller session. Revoke still kills the link. Staff revoke needs the grant on.

## What not to expect

No document room, no valuation fields, no people roster, no Close-week wire task, no flip into IWMS. Those are later increments.
