# QVR-9 code R1 rework

Reviewed head `e4244f0b` is the rework base for the breaker commit (`989027aa`) and the audit commit (`b0df2589`), plus the dead-link finish in `d2f9fd87`. These six commits sit on that head. No pull request is open.

## Drain diff against plan R2's ~15-line budget

`noahEsEventDrain.ts` versus `origin/master`: **+84 / −12** (96-line diff). At `e4244f0b` the same file was **+68 / −10**. This rework added the cross-batch tally holder and the `forbidden_breaker` run status, about +16 / −2.

Plan R2's budget was ~15 lines: the drain calls the pure breaker helper and honors a `patient_retired` lookup result. It does not own the cutoff, the 60-second offset, or the link predicate. The diff is still over that budget. The extra lines are call-site wiring, not new rules:

- Imports for the breaker helper, the lookup result type, and the action-write audit payload.
- One tally, created in `runNoahEsEventPass` and passed through every claim batch. `handleBatch` no longer starts a fresh tally.
- The pass stores `forbidden_breaker` on the ingestion run. A plain interrupt stays `interrupted`.
- After each fetched row, the drain notes the fetch and, when the helper trips, backs off rows that are still running.
- Both patient lookups (the session id, and the chart guid after a miss) finish `failed` / `patient_retired` before `writeNoahEsAction`. The chart path checks `patient_retired` before the `guid_reuse` success.
- One `appendAuditEvent` after a successful action write. The payload is built outside the drain.

Threshold math and the 60-second `available_at` stay in `noahEsForbiddenBreaker.ts`. `deactivatedAt` retirement stays in `classifyNoahEsActionPatient`. The drain file stays off the 90% cert coverage list.

## What the rework changes

- Cert tests read sources with `__dirname`. The breaker harness types the finished status as `NoahEsEventStatus`.
- The harness honors `claimBatch`'s `LIMIT` and the claim's pending-and-owner update. Eight forbidden rows with `claimBatch` 4 trip on the fifth fetch.
- Allowlist tests reject `https://<host>.other/` for the api, token, and portal lists on qa and us. `allowlist.ts` is unchanged. US `eventSubscriptions` stays false.
- A session miss whose chart projection is `guid_reuse`, and whose chart guid has a dead Noah link, finishes `failed` / `patient_retired` and does not write an action.
- A deactivated chart with a live Noah link returns `patient_retired` on the direct hit. The survivor query is unchanged.
