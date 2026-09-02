# Acquisition CRM — architecture (increment 001: deal spine)

> Audience: operators and engineers. This is the live contract for the deal pipeline.  
> Related: [Acquisition CRM — operations](acquisition-crm-operations.md), [Features, roles, and shells](features-roles-and-shells.md).

Increment 001 is the **deal spine only**. Arrow staff in Quiver create a deal, see it on a pipeline board, open a deal overview, and advance or hold it through locked stages. Inviting the seller is optional. If invited, Apex shows the same deal in seller language. A deal can reach Close without Apex. Apex never advances a gate.

The feature key is **`acquisition.crm`**. It is **default off**. Do not turn it on in production until a human says so. When the flag is off, Quiver hides the nav item, the `/acquisitions` routes render **Not found**, and staff `/api/acquisition-deals` returns **404** (same `requireFeature` guard with `{ notFoundWhenDenied: true }` — not a third guard).

## What a deal is

A deal belongs to **one Network org** (or an Investor). `deal.org_id` is that org. It is not unscoped, not a global book, and not attached to Platform. It is not Support Service, not a Practice Group (`isPracticeGroup`), not a Practice, and not `ownerPracticeSlug`. There is no M&A role.

Grant `acquisition.crm` on that Network (or Investor) only. Users whose effective org is that org — home or `X-Org-Context` after the resolver — see that org’s whole book. No admin vs user split in this increment. Another org’s book is **404**. Controllers bind `org_id` from `principal.effectiveOrgId`. They do not read the `X-Org-Context` header. The client never sees a numeric `orgId`.

One deal row lasts the whole way. Advance updates `stage` on that row. There is no clone at Close.

This increment stores **location count and state(s) only**. No people rosters, licenses, NPI, payors, or patients. No PHI.

## Stage versus status

**Stage** is the board column. Locked order:

1. Market Participant
2. Screened
3. Lead / Target
4. Qualified / pre-LOI
5. ROFR wait
6. Due Diligence
7. Close

Lead versus Target is a tag (they initiated / we initiated), not two columns. Screened is just a column. Due Diligence is one column. Close is a column — no Close burst, no flip to integration, no IWMS absorb.

The team nickname for ROFR wait is “purgatory.” That word is **never** on the board, in Apex, or in seller URLs.

**Status** is independent: Active, On Hold, Passed-Dead, Closed. Status can change at any stage. On Hold does not move the card. Revisit is a flag on Passed-Dead, not a column.

## LOI gate

LOI signed (Yes/No) plus a date live on the deal. They are **not** a board column. Staff cannot leave Qualified / pre-LOI until LOI signed is Yes. Advance is always a staff action. The API does not auto-move the card.

After the LOI gate, the next legal stage is **ROFR wait** or **Due Diligence**, depending on ROFR disposition.

## ROFR

The deal has a **disposition** plus zero or more **child rows**. An empty child list is not “none.”

| Disposition       | Meaning                                                                                                             | Next stage after LOI                             |
| ----------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Unknown (default) | We have not checked. Zero children does not change this.                                                            | ROFR wait                                        |
| None              | Staff positively indicates there are no ROFRs, via **No ROFRs on this deal**. Cannot be set while any child exists. | Due Diligence. The card never sits in ROFR wait. |
| Present           | One or more children, or staff chose Present and then adds rows. Adding the first child sets Present.               | ROFR wait until every child is clear             |

Leave ROFR wait → Due Diligence only when disposition is None, or disposition is Present **and** there is at least one child **and** every child is Waived. Unknown cannot leave.

Each child: holder; trigger (supply / loan / both / other); status (Unknown / Notice due / Window running / Waived / Exercised / Relapsed); notice date; exercise window end; close-by date.

- **Blocking:** Unknown, Notice due, Window running, Relapsed
- **Clear:** Waived
- **Terminal:** Exercised — deal status becomes Passed-Dead, reason `ROFR exercised`. The deal cannot be Active in Due Diligence or Close.

Relapsed means the close-by was missed. The child stays Relapsed and blocking until staff sets it back to Notice due (with a notice date). The system does not auto-reset.

## DD steps (thin)

DD work may start while the card is in ROFR wait. Each step has a title, a posture, and a status.

- **Run now** — internal, no external spend. May go in-progress or done before the deal is in the Due Diligence column.
- **Queue** — prep/notes allowed; cannot go in-progress or done until the deal is in Due Diligence.

On create, two steps are seeded: Confirm identity / contacts (run now) and Engage legal / accounting (queue). This is not FEAT-49 and not a template engine.

## Quiver (staff)

- Pipeline board: one column per stage. Cards show codename, legal/DBA, owner, location count, status. In ROFR wait, cards also show the blocking ROFR count.
- Create deal starts in Market Participant, status Active.
- Deal overview: identity, stage, status, LOI gate, ROFR disposition and children, DD steps, Apex invited Yes/No.
- Advance and move-back are staff-only, confirmed in the UI, and recorded with actor and timestamp. Move-back is allowed. An exercised ROFR still cannot be Active in Due Diligence or Close.
- Status: hold, pass/dead + reason (+ optional Revisit), reopen, and **Mark Closed** at any stage. Entering the Close column does not set Closed.
- Invite Apex from **Lead / Target onward** only; Market Participant and Screened refuse. Revoke kills the link. Staff copy the URL — no email.

## Apex (optional seller)

Home is a process map, not a form dump. Chrome always states: where you are, what is on you, what Arrow is doing, what is next, already done.

Seller language only:

| Internal                           | Seller                                                                                |
| ---------------------------------- | ------------------------------------------------------------------------------------- |
| Market Participant, Screened       | Not invited. If a deal is later moved back, leftover wait chrome “Arrow is reviewing” |
| Lead / Target, Qualified / pre-LOI | Getting acquainted                                                                    |
| NDA while asking or waiting        | Confidentiality                                                                       |
| LOI gate + ROFR wait               | Letter of intent (wait chrome in ROFR wait)                                           |
| Due Diligence                      | About your practice                                                                   |
| Close                              | Closing                                                                               |
| Integration (not built)            | Joining Arrow, later                                                                  |

They never see: Market Participant, Screened, Qualified Prospect, ROFR wait, Purgatory, DD-1, manufacturer ROFR, deal value, notes, VCP, pro forma.

One ask: confirm practice name and primary contact. After submit, one sentence on what happens next.

Auth is a **magic token bound to this deal**. Revoke kills it. The seller can PATCH only name/contact. Stage, status, ROFR, DD steps, notes, NDA, LOI, and disposition return **403**. Zero Apex still closes.

Seller URLs are `/s/:inviteSlug` on Apex. They do not contain internal stage names.

## What this increment does not build

Deal room / SharePoint / VDR / uploads; TTM / EV / multiples / volume / payors / people / sites; reported vs verified; escrow / earn-out; Close burst / IWMS absorb; VCP / Archimedes / pro forma; Apex self-advance or Apex pipeline; guest-user platform (INFRA-40); Care; FEAT-49 ops tasks; a schema engine; Purgatory as a label; an M&A role; practice-owned deals.

## Invariants

- One deal row the whole way. Advance updates stage on that row.
- Apex cannot PATCH stage, status, ROFR, DD steps, notes, NDA, LOI, or disposition.
- Internal stage names never appear in Apex copy, seller URLs, or page titles.
- `apexInvited = false` → no seller surface.
- NDA, LOI signed, and DD-1…DD-4 are not stage values.
- Empty ROFR children never equal None.
- Exercised ROFR cannot coexist with Active + (Due Diligence or Close).
- Deals are scoped to the effective Network (or Investor) org. Not a practice, Practice Group, Support Service, or Platform.
- No PHI in this increment.

## Attack surface (what we actually built)

- **Staff API** `/api/acquisition-deals/*` — `requireFeature(acquisition.crm, { notFoundWhenDenied: true })`. Ungranted callers get 404 `/problems/not-found` (still audited as `AUTHZ_FORBIDDEN`). Responses include internal notes and ROFR/LOI fields. Do not expose this router to Apex origins (CORS: staff SPA only).
- **Seller API** `/acq/*` — cookie `quiver.acq.sid`, host-only, separate from `quiver.guest.sid` and the staff session. Not gated by `acquisition.crm`. A claimed cookie stays live if staff later turns the flag off; **Revoke** is the kill switch. Claim looks up a SHA-256 token hash. Revoke sets `revoked_at`; later claim and GET return 404.
- **Seller PATCH allow-list** — practice name, DBA, primary contact name/role/email. Forbidden keys (`stage`, `status`, `rofrDisposition`, `notes`, NDA, LOI, …) return 403 before the body is applied.
- **No file upload.** No PHI fields. No guest-workflow grant reuse.
- **Invite URL** is shown once to staff. The raw token is not stored.

## Public identifiers

Deals, ROFR children, DD steps, and invites use opaque 24-character slugs. Clients never see numeric ids.
