# ADR-0017 — Noah patient writes stay inside a confirmed chart and never overwrite a practice-owned demographic

**Status:** Proposed  
**Date:** 2026-10-04  
**Deciders:** mark.gidman@aa

## Context

FEAT-50's July 2026 certification story includes patient demographics create and update under non-exclusive patient management. Clinical action saves are not part of that story. Increments 001 through 004 and the webhook receiver are built. No Noah patient write client exists.

The App Connection already asks for `RequestWithNonExclusivePatientManagement` ([`noahEsGrantCatalog.ts:77`](../../packages/types/src/noahEsGrantCatalog.ts)). That grant, once approved, lets the platform client-credentials token create and update patients. Increment-001 ships no write. Blackhat condition BH-A2 says a later write stays gated and audited. This ADR does not add a Blackhat condition id.

Noah does not say which system owns a demographic field. `AppConnection` and `GetCurrentDataAccess` do not return a tenant or company name ([ADR-0014](0014-noah-es-operator-approval.md), line 11). A harvest of the chart cannot tell a practice-system value from an empty one that Quiver may fill. The certification addendum of 2026-10-01 says the allowance is confirmed with the practice, its PMS, or HIMSA.

[ADR-0015](0015-noah-es-webhook-event-receiver.md) condition 10 already requires a `noah_es_write_echo` row before any HIMSA call that can generate a webhook. The table exists. The entity comment says this increment creates, reads, and deletes expired rows, and does not insert ([`NoahEsWriteEcho.ts:3-5`](../../apps/api/src/entities/NoahEsWriteEcho.ts)). `correlation_id` may be null (`:17`). `patient_resource_id` is required (`:21`). A create has no Noah patient id until HIMSA returns one.

The event drain must not start a Noah write. That path fetches and projects. A demographics write is an outbound operator action.

## Decision

Quiver does not write a Noah patient until this ADR is accepted and the unmet conditions below are confirmed. The write, when it exists, follows the rules in this section. This records the gate under **R0.5**. It is not an accepted tradeoff, and it is not in the engineering-standards register, while the status is Proposed. A write that overwrote a practice-owned value without a signal would violate **R0.4**.

- The grant stays `RequestWithNonExclusivePatientManagement`. The write never requests or uses exclusive patient management.
- Quiver writes a Noah chart only where the practice, its PMS, or HIMSA has confirmed that Quiver may write it. Quiver does not overwrite a demographic the practice system owns. Noah does not return an owner for a field, and this decision does not invent a harvest diff or a HIMSA field that detects one.
- The write covers mandatory patient fields, manual numbering, and groups and locations. Location and PatientGroup are different HIMSA types. A location id is never sent as a group id, or the reverse. A crossed id is a refusal.
- Quiver does not generate `PatientNo`. When the tenant requires a number and none was given, the write does not proceed.
- The writer inserts `noah_es_write_echo` before the HIMSA call, as ADR-0015 condition 10 requires. A HIMSA failure after that insert leaves the row in place, so a late notification still matches. This decision does not change the table and does not redesign the receiver.
- Clinical action saves stay out. There is no audiogram, speech, REM, or fitting save, and no action POST.
- On the certification path an operator starts the write, and only for a connected practice. The event drain never starts one. Care signup is not this decision.
- When a write UI ships, BH-A2 still applies. The audit records the actor, the org, and the outcome. Patient names, numbers, and the chart body stay out of audit `details`.

## Conditions this decision must meet

These are not met. Patient create and update code does not start until they are confirmed. Naming them here is the record. It is not a guess at the rule.

- **Which charts, and which fields.** The practice confirmation that names the charts Quiver may write, and the demographic fields that confirmation covers. Create and update may differ. This ADR does not choose between refusing the whole write and leaving an unconfirmed field unchanged. Either behavior must not overwrite a practice-owned value.
- **Mandatory fields and numbering.** How a missing mandatory field blocks the write when the tenant's required set is not the catalog default. What the operator enters for `PatientNo`, and what a collision does.
- **Echo on create.** How insert-before-call holds when `patient_resource_id` is required and the create does not yet have a Noah patient id. A later code slice may need a migration. This ADR does not apply one.

The crossed-id refusal, the ban on generating `PatientNo`, the ban on exclusive management, and the ban on clinical action saves are met as decisions. Insert-before-call is met as a decision for an update that already has a patient resource id. How a create satisfies it is the unmet condition above. None of these are met as code, because this ADR builds none.

## Consequences

No Noah patient write ships with this ADR. The certification worksheet cannot claim a demographics write until the code slice exists and these conditions are confirmed.

A confirmation that is wrong lets Quiver change a chart the practice system still owns. Noah will not flag that. The operator's confirmation is the control, as it is for tenant ownership in ADR-0014.

An echo row left behind after a failed HIMSA call will suppress a matching notification for up to ten minutes. That is the same window ADR-0015 already set. A real change from the practice system for that patient in that window can be recorded as `self_echo` and not projected. ADR-0015 already names that false positive as a revisit trigger.

## Alternatives considered

- **Detect practice-owned fields from the stored chart.** Rejected. A present value is not proof of who wrote it, and an empty value is not proof that Quiver may fill it.
- **Wait for a HIMSA owner field.** That field is not on the App Connection response. Waiting would leave the certification write with no rule. If HIMSA later returns an owner, this decision reopens.
- **Exclusive patient management.** Rejected. It locks the Noah client out of the chart. The grant already asks for non-exclusive management.
- **Save audiogram, speech, REM, or fitting actions in the same feature.** Rejected. Those saves are a different certification path, with sample data and extra HIMSA lab time. Demographics write does not include them.
- **Insert the echo row only after HIMSA returns a patient id.** That meets the current non-null column and breaks condition 10, which requires the insert before the call. The create gap stays a condition instead.

## Revisit triggers

- The practice, its PMS, or HIMSA confirms which charts and fields Quiver may write, or which `PatientNo` collision behavior to use.
- HIMSA returns an owner for a demographic field, or a tenant or company name on the App Connection response.
- A create cannot insert `noah_es_write_echo` before the call without a schema change.
- Care signup needs to write a Noah patient.
- Mark opts into audiogram, speech, REM, or fitting saves.
- An echo row suppresses a practice-system change that should have been projected.
