# Marketing support lists — architecture

Increment-001 ships config-driven **support lists** (cohorts) behind `marketing.support_lists`. The key is a PHI feature, default **off**, and is **not** auto-granted to `platform_admin`. Pilots are turned on only through Feature Access.

## Surface

Staff in `apps/web` at `/marketing/lists` can define a list, preview live matches, run a hit ledger, and download a server-built CSV. A named person retrieves that CSV through the Apex guest shell. The session is a marketing-purpose grant on the guest cookie. It cannot open Care charts or Apex visit packets. Visit guest grants cannot download the file.

Public handles are opaque slugs. Controllers never read `X-Org-Context`; services take `principal.effectiveOrgId`.

## Matcher

Criteria are a closed Zod document in `@quiver/types`, not SQL. Every predicate in `all` is an AND. Delay, appointment status, and appointment type constrain one visit. Age, not-returned, and no-future-visit are patient-level and do not pick the trigger. If a visit matches, that visit stays the trigger even when a device predicate also matches. A device with no qualifying visit does not match a visit rule.

Loading and matching are split:

- The scan walks org-scoped CDR patients by `id` greater than the last id, and discards each page after matching. It does not keep every match's visits and contact fields until the call finishes. Criteria that cannot name a visit or a device do not scan. A payload preview stops at the first match. When the preview connection closes, the walk stops before the next page and that partial count is not returned or audited. Above 50,000 live patients the call fails. A run writes its hits and the finished run row in one transaction, so a failure does not leave a completed run with a partial ledger.
- `evaluateMatch(graph, criteria, evaluationAt, { streamDedupe })` is pure. Preview and run both call it. Preview does not write memberships.

Re-run keeps the original `hit_at` and never clears `activated_at`. The inserting run is stored as the item's first-added run. A later re-match does not move it. A null first-added run is Earlier items. Deactivate, activate, webhook send, and guest download do not assign it.

`haf_completed` stays in the vocabulary and is rejected until a harvested HAF mapping exists. Pediatric in v1 is **age from date of birth** (there is no Pediatric appointment-type key). Not-returned is its own AND on the harvested device: `deactivated_at` and `discarded_at` null, and a linked HA line `returned_at` null. It is not tied to the triggering visit until CDR has that link. List A’s preset is a completed Fitting or Test and Fit visit, 45 days after that visit, counted in UTC calendar dates, plus that device predicate, plus no non-canceled future visit before evaluation plus 3 months. Stream dedupe is off on that preset and on for the 5-day completed-visit preset.

An event delay may also set `maxDelayDays`. The wait is then a closed window of UTC calendar dates: at least `delayDays` old and at most `maxDelayDays` old, and both ends count. Omit `maxDelayDays` and the wait has no ceiling, which is how lists saved before the field, and both presets, still behave. The window filters visits or hearing-aid devices, and the newest record still inside it is the trigger. An older fitting outside the window does not remove a newer fitting that is inside it.

`exclude_email_domains` is patient-level. `example.com` drops that host. `*.example.com` drops any host under it and leaves `example.com` itself. A checkbox on the same rule drops a null or blank email. A present address with no readable host stays unless a pattern matches it. The rule does not start a scan on its own.

## Columns and CSV

CSV headers and webhook tokens share `MARKETING_SUPPORT_LIST_COLUMNS`. Stored column order is CSV order and token order. Denied: `ehr_id`, serials, notes/raw payloads, `secondary_phone`, and street lines. The default set is patient slug, name, date of birth, visit type and date, email, and phone. CSV responses send `Cache-Control: no-store`. `do_not_email` / `do_not_message` may appear as columns; they do not auto-drop CSV rows.

## Webhook

One destination per list. The operator sets an HTTPS URL (no userinfo, no query string), GET or POST, a template, and headers. Header values are encrypted with purpose `marketing_support_list.webhook_header` and subject equal to the list slug. The API returns header names only. Quiver does not sign the request.

Send is a staff-driven batch inside the request, not the background work queue. The host is resolved once per batch. Every answer must be a public address, and the connection uses that address rather than looking the name up again. Each partner call is capped at about 5 seconds. A completed 429 or 5xx is retried once. A timeout is not retried, because the partner may already have accepted the request. The batch stops inside about 20 seconds. The screen calls again only while a batch is still delivering hits. The screen calls again until the selection is finished or the operator stops. Each partner result is audited with the list slug, member slug, and final status code. The URL, header values, and body stay out of the audit. Unknown tokens fail that hit and do not send a partial body. A payload preview hydrates only the list's selected columns and stops at the first matching patient. Redirects are failures. A hit is activated with channel `webhook` only after a final 2xx. Request and response bodies are not stored. A GET template is sent as the query string, so those values are PHI in the partner’s logs. POST sends the template as the body. Paused lists cannot send. The production feature grant stays off until a person enables it. The design is ADR-0013.

## Guest CSV retrieve

Staff invite allowlisted emails from Delivery → CSV invite. The invite email, the verification-code email, and the Apex download page show the list's display name. The CSV file name is `<list-name>_<YYYY-MM-DD>.csv`, built from that name in America/Chicago, not `<list slug>.download.csv`. Webhook fields are on Delivery → Webhook. At most one active grant exists per list and normalized email. A mail failure revokes only that grant. When an earlier message in the same request has already been sent, the response returns those issued grants and the unsent addresses instead of failing the whole request. When every send fails, the request fails and no grant stays active. The invite freezes column keys and member slugs for 14 days. Quiver emails a landing fragment on the Apex guest shell. The message has no code, no CSV, and no patient fields. Loading the page starts a marketing session and does not send mail. The recipient requests a code. OTP success marks that cookie verified. The grant’s `verified_at` is status for the first success, not the download gate. The CSV is built on the server from the snapshot. A slug missing from the list org, and a null patient graph, are omitted. The rest of the file is returned. An omitted row is not activated. An existing activation, including channel `webhook`, is left alone. The first successful download sets `activated_at` with channel `otp` where it is still null. Later downloads in the window stay audited. Revoke, expiry, a paused list, a disabled `marketing.support_lists` grant, and an unverified session refuse the code send, the code check, and the download. The feature check is the list org’s grant. Guest routes do not read `X-Org-Context`. Staff invite and revoke are staff audits. Verify and download are guest audits with `actor_grant_id` null.

One guest session holds up to 16 marketing grants, one entry per grant slug. Verify, the code email, and the CSV name the slug. Another invite in the same browser does not replace the rest. Opening a link again clears verification for that slug until the code succeeds. A cookie from before this shape has to open the link again. A second browser still enters the code. Visit routes still reject the purpose.

After the code succeeds, the Apex page lists the runs that first-added a still-live item in that invite, plus Earlier items when any live snapshot row has no first-added run. Full list is selected by default and downloads the same file as before. The recipient can check runs, and Earlier items, at download time. "Since my last download" checks the runs this recipient has not downloaded yet and leaves already-downloaded runs unchecked. It does not compare a run's evaluation time with the last download. It never preselects Earlier items, whatever downloaded-by-you says on that row. With no history the shortcut is disabled and says there is no previous download. History starts when this ships.

Each guest download writes one history row and one row per included run. A full download records every first-added run that was in the file, and Earlier items when a null-run row was exported. A runs download records the runs the recipient selected, including when the file has no rows, and records Earlier items when that option was selected. Verify stays at 20 requests per minute per IP. The runs read and the CSV share a separate bucket of 60 requests per minute per IP.

Download history is kept until 90 × 24 hours after the earlier of the invite's expiry and revoke. A daily job at 03:00 America/Chicago then deletes per-run rows, then download rows, then code attempts. The invite grant stays. The job writes no audit row. After that purge the history is gone, so the shortcut says there is no previous download and Full list stays the default.

## Authz

Every `/api/marketing` route uses `requireFeature(..., 'marketing.support_lists')` and `requirePhiAccess()`. Flag off is a 403 with no CSV bytes. `/marketing` is **not** on the customer clinical practice gate; network hats see empty practice-scoped lists until product says otherwise.

PHI reads and writes emit `req.audit.log` with counts and slugs only — never names, dates of birth, emails, phones, or CSV cells.
