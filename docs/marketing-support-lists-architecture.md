# Marketing support lists — architecture

Increment-001 ships config-driven **support lists** (cohorts) behind `marketing.support_lists`. The key is a PHI feature, default **off**, and is **not** auto-granted to `platform_admin`. Pilots are turned on only through Feature Access.

## Surface

Staff in `apps/web` at `/marketing/lists` can define a list, preview live matches, run a hit ledger, and download a server-built CSV. Care and Apex are out of scope. Guest tokens are not used.

Public handles are opaque slugs. Controllers never read `X-Org-Context`; services take `principal.effectiveOrgId`.

## Matcher

Criteria are a closed Zod document in `@quiver/types`, not SQL. Every predicate in `all` is an AND. Delay, appointment status, and appointment type constrain one visit. Age, not-returned, and no-future-visit are patient-level and do not pick the trigger. If a visit matches, that visit stays the trigger even when a device predicate also matches. A device with no qualifying visit does not match a visit rule.

Loading and matching are split:

- The scan walks org-scoped CDR patients by `id` greater than the last id, and discards each page after matching. It does not keep every match's visits and contact fields until the call finishes. Criteria that cannot name a visit or a device do not scan. A payload preview stops at the first match. When the preview connection closes, the walk stops before the next page and that partial count is not returned or audited. Above 50,000 live patients the call fails. A run writes its hits and the finished run row in one transaction, so a failure does not leave a completed run with a partial ledger.
- `evaluateMatch(graph, criteria, evaluationAt, { streamDedupe })` is pure. Preview and run both call it. Preview does not write memberships.

Re-run keeps the original `hit_at` and never clears `activated_at`.

`haf_completed` stays in the vocabulary and is rejected until a harvested HAF mapping exists. Pediatric in v1 is **age from date of birth** (there is no Pediatric appointment-type key). Not-returned is its own AND on the harvested device: `deactivated_at` and `discarded_at` null, and a linked HA line `returned_at` null. It is not tied to the triggering visit until CDR has that link. List A’s preset is a completed Fitting or Test and Fit visit, 45 civil UTC days after that visit, plus that device predicate, plus no non-canceled future visit before evaluation plus 3 months. Stream dedupe is off on that preset and on for the 5-day completed-visit preset.

## Columns and CSV

CSV headers and webhook tokens share `MARKETING_SUPPORT_LIST_COLUMNS`. Stored column order is CSV order and token order. Denied: `ehr_id`, serials, notes/raw payloads, `secondary_phone`, and street lines. The default set is patient slug, name, date of birth, visit type and date, email, and phone. CSV responses send `Cache-Control: no-store`. `do_not_email` / `do_not_message` may appear as columns; they do not auto-drop CSV rows.

## Webhook

One destination per list. The operator sets an HTTPS URL (no userinfo, no query string), GET or POST, a template, and headers. Header values are encrypted with purpose `marketing_support_list.webhook_header` and subject equal to the list slug. The API returns header names only. Quiver does not sign the request.

Send is a staff-driven batch inside the request, not the background work queue. The host is resolved once per batch. Every answer must be a public address, and the connection uses that address rather than looking the name up again. Each partner call is capped at about 5 seconds. A completed 429 or 5xx is retried once. A timeout is not retried, because the partner may already have accepted the request. The batch stops inside about 20 seconds. The screen calls again only while a batch is still delivering hits. The screen calls again until the selection is finished or the operator stops. Each partner result is audited with the list slug, member slug, and final status code. The URL, header values, and body stay out of the audit. Unknown tokens fail that hit and do not send a partial body. A payload preview hydrates only the list's selected columns and stops at the first matching patient. Redirects are failures. A hit is activated with channel `webhook` only after a final 2xx. Request and response bodies are not stored. A GET template is sent as the query string, so those values are PHI in the partner’s logs. POST sends the template as the body. Paused lists cannot send. The production feature grant stays off until a person enables it. The design is ADR-0013.

## One-time CSV link

Staff issue a single-use link for the unactivated hits and the column keys at that moment. The token is the URL fragment on `/marketing/download`. That page is outside the staff login shell and POSTs the token to `/marketing-downloads/redeem`. Redeem is not under `/api`, does not use the guest cookie, and treats the token as the PHI gate after checking the list org’s feature grant. The first successful redeem returns the CSV and sets `activated_at` with channel `otp`. Replay, expiry, revoke, a paused list, and a disabled feature all refuse. Quiver does not email the link.

## Authz

Every `/api/marketing` route uses `requireFeature(..., 'marketing.support_lists')` and `requirePhiAccess()`. Flag off is a 403 with no CSV bytes. `/marketing` is **not** on the customer clinical practice gate; network hats see empty practice-scoped lists until product says otherwise.

PHI reads and writes emit `req.audit.log` with counts and slugs only — never names, dates of birth, emails, phones, or CSV cells.
