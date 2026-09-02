# Acquisition CRM — operations (increment 001)

> Audience: platform operators turning the deal spine on in **test**.  
> Related: [Acquisition CRM — architecture](acquisition-crm-architecture.md).

## Flag

Key: **`acquisition.crm`**. Default **off** for every org type and role, including Platform admin.

**Do not enable this in production** until a human release owner says so. Ship on `master` behind the flag.

To use it in test:

1. Open **Feature access**.
2. Grant `acquisition.crm` on the Platform org for `platform_admin` (and `platform_user` if those staff should see the board).
3. Reload Quiver. **Acquisitions** appears under Financial in the operator shell.
4. If the grant is off, `/acquisitions` shows **Not found**, the nav item is hidden, and staff `/api/acquisition-deals` returns 404 (not 403).

## Staff flow

1. **Create deal** — codename, legal name, who started it (Lead / Target). Starts in Market Participant, Active.
2. Advance through the columns. Confirm each move.
3. At Qualified / pre-LOI, mark **LOI signed** before advancing.
4. Either click **No ROFRs on this deal** (None path → Due Diligence) or add ROFR rows (Present path → ROFR wait until every row is Waived).
5. Hold, pass/dead (reason required; Revisit is optional), or reopen without changing the column.
6. **Invite Apex** is optional. Copy the link. **Revoke** kills it.

A deal with no invite can still reach Close.

## Seller flow

The seller opens the magic link on Apex (`/s/…`). They see seller words only. They confirm practice name and primary contact. That submit does not change the stage. After revoke, the link is gone.

## What not to expect

No document room, no valuation fields, no people roster, no Close-week wire task, no flip into IWMS. Those are later increments.
