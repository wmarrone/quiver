# ADR-0009 — Pre-launch billing purge is a named hard-delete; in-place replay stays unbuilt

**Status:** Accepted (pre-launch purge and CSV re-drive have been run for the two practices that had billing content; further purges are closed; in-place replay on `applyCsvOnlyFeedRow` remains unbuilt)  
**Date:** 2026-09-14  
**Deciders:** mark.gidman@aa

## Context

The nightly `line_item` projection was written against UI-report column names. The feed uses `item_`-prefixed headers (`item_amount`, `item_delivered_at`, …). Those cells were silently dropped, invoice totals stamped $0, and delivery dates almost never applied. Hash keys omitted money and delivery, so a later “staff marked it delivered” row hashed identically and never wrote.

Production has the bad facts and the original inbound files. Nobody is consuming the dollars yet. IWMS, patients, visits, devices, and measures must stay. There is no full snapshot coming from the vendor.

As of 2026-09-21 that remediation has been carried out: the two practices that had billing content were purged and their CSV files were re-driven. The financial dashboards now consume invoiced, delivered, and collected dollars, so the first revisit trigger below is in force. The paragraphs above are the situation when this decision was accepted.

The two apply paths are not the intuitive split:

- **Dual-written** via `applyFeedRow` → `mergeEqualTrust`: `patient`, `visit`, and **`line_item`**. Replay-order safe.
- **CSV-only** via `applyCsvOnlyFeedRow` (blind `Object.assign`, no stamp comparison): `invoice`/`sale`, `payment`, `refund`, `adjustment`. An older file with a new capture would overwrite newer values.
- **Hearing-aid** is an overlay through `applyHearingAidFeedRow`, not either path.

AGENTS.md permits hard-delete only where a named exception already exists.

## Decision

Before launch, fix existing billing data by **purging billing facts and their captures for one org at a time**, resetting that practice’s inbound files, and re-driving the CSV feed that already sits in `cdr_inbound_file`. Do not build in-place replay now.

This is the named hard-delete exception: **pre-launch, one org at a time, billing facts plus the feed and harvest billing captures listed below, explicitly not patients, visits, devices, measures, or any IWMS table.**

Capture kinds deleted so they cannot hash-skip: `invoice_feed`, `line_item_feed`, `payment_feed`, `refund_feed`, `adjustment_feed`, **`hearing_aid_feed`**, harvest `line_item`, and break-glass `invoice` / `payment`. Deleting `hearing_aid_feed` is required to relink devices: `applyHearingAidFeedRow` hash-skips when the capture survives, so resetting the HA file alone cannot restore `invoice_id` / `line_item_id` after `ON DELETE SET NULL`. Device rows themselves are not deleted. Deleting bare `invoice` / `payment` removes a blocker, not a rebuild path — nothing replays those attended uploads.

The CSV re-drive is how sale/invoice, payment, refund, and adjustment come back. An HTTP line-item sync afterwards is optional freshness, not how invoices or cash return.

## Conditions this decision must meet

- `--org` is required. A kind-wide file reset is forbidden: `cdr_inbound_file` is keyed by `suno_practice_id`, so the job resolves `Org.ehrPracticeId` and touches only that practice.
- Purge and inbound-file reset run in the **same transaction** so a crash cannot leave an org with deleted facts and no queued rebuild.
- `--dry-run` prints per-table counts without deleting.
- A `reprocess_requested_at` exemption prevents 14-day night-key aging from gapping a multi-tick replay of the Sep 4 backfill. The flag clears when the file reaches `consumed`.
- The job writes `appendAuditEvent` with `actor_user_id` null, `ipAddress` `0.0.0.0`, `actorOrgId` / `effectiveOrgId` the purged org, per-table counts in `details`, no PHI.
- Device `invoice_id` / `line_item_id` null themselves via `ON DELETE SET NULL`. Hearing-aid files are reset **and** `hearing_aid_feed` captures are deleted so the overlay can relink.

## Consequences

- Attended UI-report billing uploads for that org are lost and are not rebuilt. Accepted: the feed plus API harvest carry what we need.
- The one-time purge and re-drive are done. `cdr-billing-reprocess` must not be run again. After real users depend on these dollars, purge-and-reprocess is no longer acceptable. The missing work is a record-stamp guard on `applyCsvOnlyFeedRow` for the four CSV-only kinds only. Adding that guard to `line_item` would be the wrong fix — line items already go through `mergeEqualTrust`.
- One hash-version number must not mean two algorithms. `SUNO_LINE_ITEM_FEED_HASH_VERSION` and `SUNO_REFUND_FEED_HASH_VERSION` are 2 because recovered columns entered the hash. Hearing-aid hash version stays 1; Status / Delivered At are deliberately unmapped (`CdrPatientDevice` has no columns for them).

## Alternatives considered

**In-place replay of consumed files by bumping hash versions.** Declined for now: CSV-only kinds have no stamp guard, so a stale file would overwrite current invoices and cash. Building that guard is the post-launch path, not a prerequisite for getting dollars into an unused database.

**Hand-run SQL in the RDS console.** Impossible: prod Aurora is private, no Data API, no bastion, `enable_execute_command` is false. A one-off Fargate task is the only path.

**Request another vendor full snapshot.** The vendor sends deltas. Sep 4 was a one-off backfill; we are not requesting more.

## Revisit triggers

- Any consumer of invoiced, delivered, or collected dollars is live — purge is then a HIPAA/data-loss event, not a remediation.
- A later feed defect that needs replay after launch — that is when `applyCsvOnlyFeedRow` gets a stamp comparison, not another purge.
- A billing file with `reprocess_requested_at` set stays `importing` past the next remap window — the aging exemption has overstayed.
