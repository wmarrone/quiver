# ADR-0017 — Noah patient writes stay inside a confirmed chart and never overwrite a practice-owned demographic

**Status:** Accepted  
**Date:** 2026-10-04  
**Deciders:** mark.gidman@aa

## Context

FEAT-50's July 2026 certification submission is the read path, the Noah tab, and webhooks. Patient demographics create and update stay under this ADR and are not part of that submission. Clinical action saves are not part of it either. Increments 001 through 004 and the webhook receiver are built. No Noah patient write client exists.

This certification submission sends `DoNotRequest` on `controlPatientManagement` ([`noahEsGrantCatalog.ts`](../../packages/types/src/noahEsGrantCatalog.ts)). It does not request `RequestWithNonExclusivePatientManagement`. When the writer ships, that is the grant it asks for. Blackhat condition BH-A2 says a later write stays gated and audited. This ADR does not add a Blackhat condition id.

Noah does not say which system owns a demographic field. `AppConnection` and `GetCurrentDataAccess` do not return a tenant or company name ([ADR-0014](0014-noah-es-operator-approval.md), line 11). A harvest of the chart cannot tell a practice-system value from an empty one that Quiver may fill. The certification addendum of 2026-10-01 says the allowance is confirmed with the practice, its PMS, or HIMSA.

[ADR-0015](0015-noah-es-webhook-event-receiver.md) condition 10 already requires a `noah_es_write_echo` row before any HIMSA call that can generate a webhook. The table exists. The entity comment says this increment creates, reads, and deletes expired rows, and does not insert ([`NoahEsWriteEcho.ts:3-5`](../../apps/api/src/entities/NoahEsWriteEcho.ts)). `correlation_id` may be null (`:17`). `patient_resource_id` is required today (`:21`; migration [`1745645100112-NoahEsWebhooks.ts:105`](../../apps/api/src/migrations/1745645100112-NoahEsWebhooks.ts)). A create has no Noah patient id until HIMSA returns one. When the notice has a correlation id, the drain matches the echo on that id and does not read the patient id ([`noahEsEventDrain.ts:633-639`](../../apps/api/src/services/noahEs/noahEsEventDrain.ts)). When the notice has no correlation id, the drain matches `patient_resource_id` ([`noahEsEventDrain.ts:641-648`](../../apps/api/src/services/noahEs/noahEsEventDrain.ts)).

The event drain must not start a Noah write. That path fetches and projects. A demographics write is an outbound operator action.

## Decision

Quiver writes a Noah patient only under the rules in this section. This is an accepted tradeoff under **R0.5**. The code slice has not started. A write that overwrote a practice-owned value without a signal would violate **R0.4**.

- This certification sends `DoNotRequest`. The writer asks for `RequestWithNonExclusivePatientManagement` only when it ships. The write never requests or uses exclusive patient management.
- The confirmation is stored on the practice, one row per connected practice, not on the patient. That row records whether create is allowed, whether update is allowed, and the demographic fields the confirmation covers.
- An unconfirmed field is omitted from the write. If a mandatory field is unconfirmed, the whole write is refused. Quiver never overwrites a field the practice system owns. Noah does not return an owner for a field, and this decision does not invent a harvest diff or a HIMSA field that detects one. The confirmation is the allow-list.
- The write covers mandatory patient fields, manual numbering, and groups and locations. Location and PatientGroup both travel in `patientGroupId`. They are split by type, Location versus PatientGroup. A location id in a PatientGroup slot, or the reverse, is a refusal.
- An update sends the location and patient group already on that patient. A create, or an explicit move, is the only time Quiver picks from the practice's allowed list.
- If the tenant requires a field the catalog default does not, and that value was not given, the write is refused and the refusal names the field. The operator enters `PatientNo`. Quiver never generates one. On a collision, that write is refused and the existing patient is left unchanged.
- The writer inserts `noah_es_write_echo` before the HIMSA call, as ADR-0015 condition 10 requires. The echo is never inserted after the call. A later migration allows `patient_resource_id` to be null and adds a create marker. This ADR does not apply that migration, and it does not edit ADR-0015.
- A create inserts the echo row first, with the create marker and no patient id. After a successful create, the returned id is stored on that same row. A failure leaves the row in place with no id. A notice whose `correlation_id` matches that row is recorded and not projected, the same as ADR-0015 condition 10, even though the row has no patient id. A missing patient id is not a match key. It applies only when the notice has nothing else to match. An update inserts the row with its patient id already set. A HIMSA failure after that insert leaves the row, so a late notification still matches.
- Clinical action saves stay out. There is no audiogram, speech, REM, or fitting save, and no action POST.
- On the certification path an operator starts the write, and only for a connected practice. The event drain never starts one. Care signup is not this decision.
- When a write UI ships, BH-A2 still applies. The audit records the actor, the org, and the outcome. Patient names, numbers, and the chart body stay out of audit `details`.

## Conditions this decision must meet

The confirmation row, the omit-or-refuse rule, the `PatientNo` collision rule, and the nullable create echo are met as decisions. They are not met as code. Patient create and update code, the echo migration, and the fallback match are the next slice.

- One row per connected practice holds create allowed, update allowed, and the demographic fields that confirmation covers. An unconfirmed field is omitted. A mandatory field that is unconfirmed refuses the whole write.
- A tenant-required field outside the catalog default, with no value given, refuses the write and names the field. A `PatientNo` collision refuses that write and leaves the existing patient unchanged.
- `patient_resource_id` may be null until HIMSA returns an id. The create echo is inserted first. A matching `correlation_id` still suppresses that notice. A missing patient id is not a match key, and it applies only when the notice has no correlation id.

## Consequences

This ADR stays Accepted. The writer is not part of this certification submission. This submission is the read path, the Noah tab, and webhooks, and its App Connection does not request `RequestWithNonExclusivePatientManagement`.

No Noah patient write ships with this ADR. The July worksheet must not promise a demographics write.

A confirmation that is wrong lets Quiver change a field the practice system still owns, because the confirmation is the allow-list and Noah will not flag the overwrite. The operator's confirmation is the control, as it is for tenant ownership in ADR-0014. An unconfirmed optional field is left off the request, so a practice-owned value in that field stays as it is.

An update echo left behind after a failed HIMSA call still has its patient id, so it suppresses a matching notification for up to ten minutes. That is the same window ADR-0015 already set. A real change from the practice system for that patient in that window can be recorded as `self_echo` and not projected.

A create echo has no patient id until the returned id is stored. A notice with the same correlation id is still recorded and not projected. A notice with no correlation id is not suppressed until that id is stored, because a missing patient id is not a match key. A failed create leaves the row with no id and still suppresses a notice that carries the same correlation id.

## Alternatives considered

- **Detect practice-owned fields from the stored chart.** Rejected. A present value is not proof of who wrote it, and an empty value is not proof that Quiver may fill it.
- **Wait for a HIMSA owner field.** That field is not on the App Connection response. Waiting would leave the certification write with no rule. If HIMSA later returns an owner, this decision reopens.
- **Exclusive patient management.** Rejected. It locks the Noah client out of the chart. This certification sends `DoNotRequest`. The writer asks for non-exclusive management only when it ships.
- **Save audiogram, speech, REM, or fitting actions in the same feature.** Rejected. Those saves are a different certification path, with sample data and extra HIMSA lab time. Demographics write does not include them.
- **Store the confirmation on each patient.** Rejected. Noah does not say which chart Quiver may write. The allowance is one row for the connected practice.
- **Refuse the whole write whenever any field is unconfirmed.** Rejected for optional fields. Those are omitted. A mandatory unconfirmed field still refuses the whole write.
- **Generate `PatientNo`, or update the patient that already holds it.** Rejected. A collision refuses that write and leaves the existing patient unchanged.
- **Insert the echo row only after HIMSA returns a patient id.** That meets the current non-null column and breaks condition 10, which requires the insert before the call.
- **Put a placeholder patient id on the create echo.** A placeholder could match a real patient on the fallback. Null is not a match key. A correlation id still suppresses.

## Revisit triggers

- The confirmation needs to differ by patient or chart, rather than one row per connected practice.
- HIMSA returns an owner for a demographic field, or a tenant or company name on the App Connection response.
- A notice with no correlation id arrives before the returned patient id is stored, and that projection is wrong often enough to matter.
- Care signup needs to write a Noah patient.
- Mark opts into audiogram, speech, REM, or fitting saves.
- An echo row suppresses a practice-system change that should have been projected.
