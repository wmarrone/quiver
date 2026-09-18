# Marketing support lists — architecture

Increment-001 ships config-driven **support lists** (cohorts) behind `marketing.support_lists`. The key is a PHI feature, default **off**, and is **not** auto-granted to `platform_admin`. Pilots are turned on only through Feature Access.

## Surface

Staff in `apps/web` at `/marketing/lists` can define a list, preview live matches, run a hit ledger, and download a server-built CSV. Care and Apex are out of scope. Guest tokens are not used.

Public handles are opaque slugs. Controllers never read `X-Org-Context`; services take `principal.effectiveOrgId`.

## Matcher

Criteria are a closed Zod document in `@quiver/types`, not SQL. Loading and matching are split:

- `loadCandidateGraphs(orgId, …)` reads org-scoped CDR patients, visits, devices, and live memberships.
- `evaluateMatch(graph, criteria, evaluationAt, { streamDedupe })` is pure. Preview and run both call it.

`haf_completed` is in the vocabulary so List A can be expressed, but the matcher rejects it as `not_implemented` until a harvested HAF mapping exists. Pediatric in v1 is **age from date of birth**. Not-returned uses the harvested device `deactivated_at` plus a linked HA line `returned_at` when present — no invented CDR column.

## Columns and CSV

CSV headers and (later) webhook tokens share `MARKETING_SUPPORT_LIST_COLUMNS`. Denied in Increment-001: `ehr_id`, serials, notes/raw payloads, `secondary_phone`, and street lines. The default set is patient slug, name, date of birth, visit type and date, email, and phone. CSV responses send `Cache-Control: no-store`. `do_not_email` / `do_not_message` may appear as columns; they do not auto-drop CSV rows.

## Webhook (gated)

Partner HTTPS send, destination CRUD, HMAC, and hydrated payload preview are **slice 4**. They must not ship until a D8 ADR is written and re-acked. This increment does not persist webhook bodies.

## Authz

Every `/api/marketing` route uses `requireFeature(..., 'marketing.support_lists')` and `requirePhiAccess()`. Flag off is a 403 with no CSV bytes. `/marketing` is **not** on the customer clinical practice gate; network hats see empty practice-scoped lists until product says otherwise.

PHI reads and writes emit `req.audit.log` with counts and slugs only — never names, dates of birth, emails, phones, or CSV cells.
