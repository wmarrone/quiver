# ADR-0013 — Partner handoff for marketing support lists

**Status:** Accepted  
**Date:** 2026-09-23  
**Deciders:** mark.gidman@aa

## Context

A support list is a cohort of harvested patients. Increment-001 can preview that cohort and download a CSV. Partners also want the same rows posted to a system they already run, or fetched from a link a staff member pastes into that system.

The background work queue in ADR-0011 wakes about every 30 minutes and takes the org ingest lease. A marketing handoff is a person clicking Send, not a harvest. Waiting on that queue would mix partner latency with ingest.

Quiver does not own the partner’s endpoint. The operator already has the URL, method, template, and any header the partner requires. Inventing a Quiver HMAC would ask every partner to implement a scheme they did not ask for.

Header values are credentials. The field-encryption key already requires an encryption context of `env`, `purpose`, and `subject`. A new purpose string does not change that key policy.

A public download link is PHI. Mounting it under `/api` would demand a staff session. Reusing the guest cookie would put a partner fetch on the Care/Apex plane.

## Decision

One destination per list. The operator sets an HTTPS URL with no userinfo and no query string, GET or POST, a template, and headers. Header values are encrypted with purpose `marketing_support_list.webhook_header` and subject equal to the list slug. After save, the API returns header names only.

Send runs inside the staff request. The name is resolved once. The connection uses an address from that check, so a later lookup cannot move it. Each partner call is limited to 5 seconds, with one retry only after a completed HTTP 429 or 5xx. A timeout is a single failure and is not sent again. The batch stops after about 20 seconds and reports how many hits remain. The screen stops when a batch delivers no hits. The screen calls again until the selection is done or the operator stops. The server blocks private, link-local, and metadata hosts before connect and does not follow redirects. Unknown template tokens fail that hit and do not send a partial body. `activated_at` with channel `webhook` is set only after a final 2xx. Request and response bodies are not stored. A GET template is appended as the query string; those values are PHI in the partner’s logs. POST uses the template as the body.

Human CSV retrieve is a marketing-purpose guest grant on `quiver.guest.sid`, not a bearer link. Staff invite an allowlisted email. Quiver emails a landing fragment on the Apex guest shell (`/m#` plus the grant slug). The fragment is not the PHI gate. The recipient requests an email code; that code is not in the URL. Verification is stored on that cookie. A second browser must enter the code again. The server builds the CSV from the column keys and member slugs frozen at invite. A missing or out-of-org slug is omitted. The grant lasts 14 days from issue. The recipient may download again until it expires or is revoked. The first successful download sets `activated_at` with channel `otp` where that timestamp is still null. Visit packet routes reject this session. `audit_log.actor_grant_id` stays null because that foreign key is the workflow grant.

`marketing.support_lists` stays default off. Turning it on for a production org remains a person’s decision in Feature Access.

This is the accepted tradeoff under R0.5 in the engineering standards: a synchronous, operator-driven handoff instead of a queue or a Quiver-signed webhook.

## Conditions this decision must meet

- A failed or non-2xx partner call does not mark the hit activated.
- A scan over the patient ceiling fails the run and writes no hits.
- Header plaintext, the destination URL, and bodies stay out of audit `details`.
- The email code is never a path or query parameter, because the audit request path keeps the path. The landing fragment is not enough to download the file.
- Production send does not start until someone enables the feature grant. That grant is still off by default.

## Consequences

- A large selection takes several requests. The operator sees remaining rows and can stop.
- GET deliveries put PHI in the partner’s access logs. POST is the form default for that reason.
- One destination per list. A second partner is a second list until a later increment.
- The 30-minute work queue is not used, so a send does not take the ingest lease and does not wait for the next drain.

## Alternatives considered

- **HMAC signed by Quiver.** Rejected because the partner owns the contract. They already tell the operator which header to send.
- **Enqueue on `scheduled_work_item`.** Rejected because that queue is the wrong latency and it holds the org ingest lease.
- **Guest-plane redeem on `workflow_access_grant`.** Rejected. A partner CSV is not a Care or Apex visit. The human path is a sibling marketing grant on the same guest cookie, and visit routes reject that purpose. Machines keep the webhook.

## Revisit triggers

- Operators routinely stop a send because the 20-second budget cannot finish a normal list.
- A partner requires a signature Quiver must compute.
- More than one destination per list becomes a normal setup.
