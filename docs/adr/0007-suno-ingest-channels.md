# ADR-0007 — Suno ingest channels: nightly feed is bulk; two precedence regimes; full walk is break-glass

**Status:** Accepted (feed, merge helper, and full-walk demotion / watermark-init are met; billing gap remains accepted as warning + delivery evidence)  
**Date:** 2026-08-31  
**Deciders:** mark.gidman@aa

## Context

HTTP is the bulk path today. A 200k-patient full walk runs 6+ hours. [ADR-0008](./0008-per-practice-parallel-ingest-execution.md) removed the global lock; it did not shrink the walk. The problem is harvesting a practice’s **full history** over HTTP, not applying watermarked updates during the day.

Suno now delivers a nightly SFTP dump of the seven sampled files (patient, appointment, sale, line_item, payment, refund, adjustment). A `hearing_aid_report` is confirmed in vendor naming and headers (2026-09-01): it is hearing-aid device instances. Unique yield (sale FKs, device discard, possibly-real active/in-use flags) is too small to dual-write; the file is parked and devices stay API-only. Do not rewrite Decision 2’s dual-written three. Two other file paths already exist and must not be collapsed into this one: UI-report Line Items / Payments uploads (different columns), and NOAH KB XML (a different vendor).

Collapsing “file vs API” into one precedence rule is the defect. CSV and API for patients, visits, and line items are equal-trust freshness disagreements, and dual-write is the steady state. Suno-NOAH is a measured 3.2× completeness gap against the KB export and the future HIMSA NOAH ES connection — “newer” is the wrong question there.

## Decision

1. The nightly SFTP feed is the bulk path; UI-report Line Items / Payments stay break-glass.
2. Precedence needs two regimes — equal-trust timestamp for the dual-written three, ranked-trust source rank for clinical measures — because one rule cannot serve both.
3. Full/unwatermarked API harvest of patient, appointment, and line-item is break-glass. Watermarked incremental harvest of those kinds stays on the scheduled tick as gap-fill and intra-day freshness. The nightly feed remains the bulk path.

Mechanics — prefixes, the timestamp triplet, the dependency graph, identity equality, column maps — live on [Suno file feed — architecture](../suno-file-feed-architecture.md). This record does not carry them.

## Conditions currently unmet

Regime 2 (NOAH source rank) is met (Phase 1b). Identity equality and record-stamp timestamps are **confirmed** — no mapping layer; timestamp precedence in Decision 2 stands. CSV datetime timezone is **confirmed UTC** (2026-09-01). `hearing_aid_report` headers landed and the file is parked (2026-09-01). Landing-zone splitter and split log are **built** (Phase 2). Remaining unmet:

- Feed path, splitter, split log — **built** (Phase 2). Patient and appointment practice CSVs are imported (Phase 5). Billing kinds (`sale` / `line_item` / `payment` / `refund` / `adjustment`) are imported (Phase 6 / 6a).
- Timestamp merge helper / API writers still last-writer-wins — **met** (Phase 4). Patient, visit, and line-item harvest plus UI-report line items use `mergeEqualTrust`. Payments UI-report uses a declared field set (not the triplet).
- Full-walk demotion / watermark-init-on-gate-open — **met** (Phase 7). Scheduled incremental of the dual-written three skips on a null watermark; init uses the patient file’s `max_source_updated_at` when this tick opened the gate, else `run.startedAt`. Queued `pending_full_resync_at` is due-now watermarked incremental.
- **Billing gap detection — accepted risk (amended 2026-08-31).** Billing (`sale` / `payment` / `refund` / `adjustment`) moves to the feed without a declared-window ledger or a guaranteed empty file. The residual risk is a file that is generated but lost, or that arrives complete while the vendor diff dropped rows. Under a delta that loss is permanent for billing rows that never change again. Compensating controls: (1) a missing-report-type **warning** after a named lateness grace window (kind and night key come from the vendor filename; not a page — `refund` / `adjustment` can legitimately be empty until the zero-row question is answered); (2) Suno's auto-backfill from the last successful run date; (3) re-export of any window on request; (4) human observation — practice staff and managers notice a missing day. Per-practice-per-kind row counts and observed min/max `*_updated_at` are stored on the inbound-file row as vendor-debug evidence and never raise an automated density alarm. The three-count integrity check (rows received / rows split / rows applied plus deferred) may alarm — a mismatch is our defect. **Non-claim:** the warning and the row counts prove delivery, not coverage. A file that arrives complete while their diff dropped rows is undetected.

## Consequences

- Component plans inherit these three. They do not re-derive bulk vs residual, one-regime merge, or “delete the API kinds.” Residual **includes** watermarked dual-write of patient, appointment, and line-item.
- ADR-0008 remains the execution ADR. This ADR does not reopen Shape B, leases, caps, or the time-only due-check. This ADR owns tick *purpose* (freshness + deferral + API-only kinds). ADR-0008 Context’s “not a freshness requirement” is superseded in purpose only; 0008’s decision body is unedited.
- Projecting vendor rollups as fact columns is how Decision 1 gets implemented wrong: patient `*_display` strings, `sale.csv` money totals (they would double-count with sums from children), and `line_item.amount_adjusted` versus `adjustment.csv` rows. If a snapshot is ever wanted it is an explicitly named vendor snapshot, never the invoice amount.
- Operator copy that says **Bring current** can walk a practice current becomes a lie once bulk is files; Phase 8 removes the button. This ADR does not ship that UI.

## Not decided / parked

- `hearing_test_conducted` — product choice, default do not project. Adopting it prefers the vendor rollup to the derived clinical signal; the two can disagree.
- Chart notes on-demand — candidate, not a commitment.

## Alternatives considered

**UI-report path as the nightly feed.** Declined: wrong columns, attended, no sale file.

**One precedence rule for all collisions** (timestamp on NOAH, or rank on patients). Declined: freshness and completeness point opposite directions on measures.

**Delete patient, appointment, and line-item API harvest when files land.** Declined: the feed would be a single point of failure with no recovery that does not involve the vendor.

**Keep incremental of those kinds off the tick after a bake** (CSV-only routine path). Declined: watermarked dual-write is the steady state — gap-fill and intra-day freshness.

## Revisit triggers

- Identity equality or record-stamp provenance is later disproven → successor ADR for precedence, not a mapping layer inside this one. (Confirmed 2026-08-31; not an open spike.)
- A gap found by a human before the system, a billing reconciliation discrepancy traced to a missing file, or practice count outgrowing human noticing → rebuild a coverage detector (declared window if Suno echoes the cursor, or the API count probe for the dual-written three).
- Zero-row answer arrives → upgrade the missing-report-type warning to a clean alarm for types that are always sent.
- Bake shows unexplained dual-write disagreement that is not a timezone or wire-format parse bug. CSV datetimes are UTC (2026-09-01).

## Related

- [Suno file feed — architecture](../suno-file-feed-architecture.md) — mechanics
- [ADR-0008](./0008-per-practice-parallel-ingest-execution.md) — per-practice parallel execution
- [ADR-0001](./0001-in-process-cdr-ingest-execution.md) — attended in-process remainder
- [Engineering standards](../dev/engineering-standards.md) R0.1 / R0.4 / R0.5
