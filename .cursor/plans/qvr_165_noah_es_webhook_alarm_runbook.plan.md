# QVR-165: NOAH ES runbook for the webhook drop and forbidden-breaker alarms

Docs only. No Terraform, no application code, and no change to `eventSubscriptions`.

The operations page is the runbook operators read. It still has no response for `NoahEsWebhookDrop` (a signed notice batch that was dropped or skipped) or `NoahEsForbiddenBreaker` (a run of forbidden event fetches). Both alarms are already defined and both notify the environment's on-call topic. The same page, and the architecture page, still say US registration is waiting on HIMSA. That claim is stale. The US target is not registered, and this change must not say that it is, and must not add a confirmation date.

The research brief in `docs/research/QVR-165.md` is the evidence. Its "alarms exist only on an unmerged branch" note is out of date: the filters, the five-minute alarms, the drop and skip reason codes, and the forbidden-breaker cutoff are on master. This plan follows the live code, not that note.

## Pending Mark

Two pieces of wording are interim. They are written so a later edit can replace them without a new card. The pull request lists both as Pending Mark.

| Item | Interim wording |
| --- | --- |
| HIMSA replacement sentence | The US NOAH ES target is not registered today; this page will be updated when that changes. |
| Who acts, and who escalates | The on-call engineer on the environment's on-call topic responds first and escalates through the platform on-call path. Same wording the audit-alarm runbook already uses. |

## Runbook entries

Add both entries to the Change notices section of `docs/noah-es-connection-operations.md`, after the existing change-notice prose and before Deletes, merges, and deprecation.

Each entry is its own subsection, named for the alarm and what it means (`NoahEsWebhookDrop`, dropped or skipped notice batches; `NoahEsForbiddenBreaker`, a run of forbidden event fetches). Inside each entry, use the same four parts as the audit-write failure section: What fired, Likely causes, What to check, Who acts.

What fired, from the live emitters:

- `NoahEsWebhookDrop` counts API log lines for a dropped batch (`webhook dropped`, reason `missing_id_or_type`) or a skipped batch (`webhook skipped`, reason `over_length`). One line in a five-minute window is enough. The metric counts lines, not the notices inside a line. A window with no matching line does not alarm. The lines are not written for a rejected signature, a connection that is not ingesting, or a single forbidden fetch.
- `NoahEsForbiddenBreaker` counts API and work-queue log lines for `event fetch forbidden breaker`. The line is counts only. The pass writes it after five forbidden fetches in a row, or when more than half of the rows are forbidden once at least ten rows are counted. Five of ten does not trip it, and a single forbidden fetch does not write the line.
- Keep each alarm distinct from `NoahEsEventIngestUnhealthy`, the registration and backlog alarm, which uses a one-hour window.

What to check, in this order, and no further:

1. The alarm and its log line (the count and the reason code for a drop or skip; the counts only for the breaker).
2. The practice ingest card: registration, last received, waiting count, and age. The card shows counts. Opening it takes a platform operator with PHI access.
3. Webhook history only when those counts do not explain the alarm. History includes patient names. Nothing from it goes into email, a ticket, or Linear.

On-call must not change the HIMSA target, `eventSubscriptions`, or grants without Mark.

Who acts, in each entry:

- Production has no NOAH ES target today, so these alarms cannot fire there.
- On-call notification is email only. A subscriber who has not confirmed the subscription receives nothing.
- The interim who-acts sentence above, marked pending confirmation with Mark.

The new text names alarms by name and purpose. It does not include account ids, key or topic identifiers, bucket names, addresses, client ids, secrets, patient examples, or event identifiers.

## Stale HIMSA sentence

Replace the US-registration wait-on-HIMSA claim with the interim sentence.

- `docs/noah-es-architecture.md`, all four places: the status line, the regional API hosts paragraph, the webhook retry question, and the webhooks row of the increment table.
- `docs/noah-es-connection-operations.md`, the Change notices paragraph. Keep the second US-target clause (not registered is expected, and it is not an alarm) consistent with the new sentence. Do not drop the alarm distinction.
- `docs/adr/0015-noah-es-webhook-event-receiver.md`, the deploy-gate bullet. Same sentence. Leave the statement that the US target does not register webhooks, so the two clauses still agree. This file is a Could, and it is not served to operators.

Do not edit the architecture sentence about the merge payload waiting on confirmation. That is a different claim. Do not edit target-catalog comments or production Terraform. Do not set US registration on.

## Operator-docs copy and the check

`docs/noah-es-connection-operations.md` is on the operator-docs manifest. Run `pnpm updocs` so `apps/api/content/operator-docs/noah-es-connection-operations.md` matches. The architecture page and the ADR are not on the manifest.

`apps/api/src/operatorDocs/__tests__/noahEsWebhookAlarmRunbook.test.ts` fails if the operations page, or the served operator-docs copy, stops naming either alarm, if either alarm's entry loses What fired, Likely causes, What to check, or Who acts, or if the old HIMSA phrases return on the operations page, the served copy, the architecture page, or the ADR. The existing manifest byte check still has to pass. It only proves the two operator copies match.

## Out of scope

- Alarm filters, the breaker, and any other Terraform.
- Application code, including `eventSubscriptions` and the target-catalog comments.
- The audit-write failure runbook. It already has its own section. This card does not extend it and does not wait on it.
- Adding the architecture page, the ADR, or the research brief to the operator-docs manifest.
- Log or SQL examples that return links, resource ids, or patient names.
