# Quiver Codebase — Replacement Cost Valuation

> **As of:** 2026-09-12 · **Git SHA:** `33a5639` · **Scope:** functional parity at shipped state
>
> Methodology and refresh instructions: [CODEBASE_VALUATION_MAINTENANCE.md](./CODEBASE_VALUATION_MAINTENANCE.md)

## Summary

| Metric                         | Value                                                            |
| ------------------------------ | ---------------------------------------------------------------- |
| **Mid-range rebuild estimate** | **$3.2M–$4.5M**                                                  |
| **Rebuild effort**             | **80–114 person-months** (~6.5–9.5 person-years)                 |
| **Total TypeScript SLOC**      | ~274,000                                                         |
| **Highest-cost asset**         | Suno dual-channel ingest + NOAH clinical decode                  |
| **Biggest cost premium**       | HIPAA compliance + audiology domain + vendor reverse engineering |

## What this measures (and what it does not)

This document estimates **replacement cost** — what a competent team would spend to rebuild this codebase from scratch to the same functional and compliance bar.

It is an **asset floor** for build-vs-buy and tech diligence. It is **not**:

- Company enterprise value (EV)
- ARR / revenue multiples
- Sale price or fundraising valuation

---

## Measured size

Counts exclude `node_modules/`, `dist/`, `.turbo/`, `.next/`, `_sandbox/`, and `_localdata/`.

| Metric                        | Value                                                                                          |
| ----------------------------- | ---------------------------------------------------------------------------------------------- |
| Total SLOC (TypeScript / TSX) | 274,094                                                                                        |
| Production SLOC               | ~193,932                                                                                       |
| Test SLOC                     | 80,162                                                                                         |
| Test-to-code ratio            | ~29%                                                                                           |
| Source files (TS / TSX)       | 1,931                                                                                          |
| Test files                    | 484                                                                                            |
| DB entities                   | 78                                                                                             |
| DB migrations                 | 109                                                                                            |
| API route modules             | 31                                                                                             |
| API service files             | 225                                                                                            |
| React components              | 193                                                                                            |
| Terraform LOC                 | 9,160                                                                                          |
| External integrations         | Suno HTTP harvest, Suno nightly CSV (SFTP), Sage/Wipfli SFTP, NOAH KB import, Cognito + OTP Lambda, KMS (central + app-fields) |

### Breakdown by area

| Area                                              | Files | Lines  |
| ------------------------------------------------- | ----- | ------ |
| API (`apps/api`)                                  | 916   | 145,202 |
| Web (`apps/web/src`)                              | 528   | 77,206 |
| Shared types (`packages/types/src`)               | 211   | 19,673 |
| Shared UI (`packages/core-ui/src`)                | 148   | 16,393 |
| API client (`packages/api-client/src`)            | 49    | 5,245  |
| Care guest app (`apps/care`)                      | 6     | 594    |
| Apex kiosk app (`apps/apex`)                      | 6     | 594    |
| Cognito OTP Lambda + email branding               | 4     | 210    |

### Domain-specific (excl. tests)

| Area                                                          | Lines  |
| ------------------------------------------------------------- | ------ |
| CDR adapters (`apps/api/src/cdr`)                             | 8,049  |
| CDR services (`apps/api/src/services/cdr`)                    | 14,618 |
| — Suno file feed importers                                    | 3,347  |
| — inbound CSV splitter                                        | 1,878  |
| — Sage republish                                              | 798    |
| VCP analytics engine                                          | 7,665  |
| Bullseye REM scorer                                           | 1,006  |
| Arrow Speech Index engine                                     | 2,151  |
| IWMS operational + locations services                         | 3,947  |

---

## Subsystem rebuild estimate (WBS)

Experienced team, greenfield, same scope and HIPAA bar. Person-months (PM) are engineering effort only; add ~30% for test parity at HIPAA-grade confidence.

Do not scale PM linearly with LOC. Domain integration and compliance dominate. Acquisitions P&L UI was retired and is not in this total.

| Subsystem                                                                      | Difficulty  | Est. PM       | Notes                                                                 |
| ------------------------------------------------------------------------------ | ----------- | ------------- | --------------------------------------------------------------------- |
| HIPAA AWS infra (Aurora, ECS, Cognito, CloudFront, KMS, SFTP, docs, jobs)      | High        | 6–9           | SFTPGo relay, app-fields CMK, documents bucket, Sage/split, precompute |
| Multi-tenant auth + org graph + feature catalog                                | High        | 7–10          | ADR-0004 grants; OU / BA-CE; encrypted IdP and EHR secrets            |
| CDR core (entities, provenance, ingest graph, billing / visits / devices)      | Very high   | 10–14         | Dual-channel ingest, equal-trust, remap — largest growth              |
| Suno HTTP adapter + NOAH clinical decode / KB import                           | **Extreme** | 14–20         | Vendor APIs, HIMSA/NOAH XML — still the largest single moat           |
| Suno file feed + SFTP + Sage republish                                         | **Extreme** | 8–12          | New ingest channel (ADR-0007); Sage is a companion, not a third EHR   |
| VCP analytics + planner                                                        | High        | 6–8           | Planner from actuals, precompute, OU / tag scoping                    |
| Bullseye REM + Arrow Speech Index                                              | High        | 5–7           | ASI shipped; fleet aggregation still absent                           |
| IWMS / facilities ops                                                          | High        | 6–9           | Locations, equipment, vendors, contracts, bulk import, portfolio nav  |
| Guest plane + questionnaires (Care / Apex)                                     | High        | 4–6           | ADR-0003 isolation is the cost; Care/Apex shells are thin             |
| Web app (persona shells, clinical review, admin)                               | Medium–high | 10–14         | More shipped surfaces; financial dashboards still stub                |
| Shared packages (types, api-client, core-ui)                                   | Medium      | 4–5           | Schemas grew with IWMS, feed, and questionnaires                      |
| **Total**                                                                      |             | **80–114 PM** |                                                                       |

---

## Cost ranges

Applied to 80–114 person-months. Rate assumptions are defined in [CODEBASE_VALUATION_MAINTENANCE.md](./CODEBASE_VALUATION_MAINTENANCE.md).

| Scenario                                      | $ / person-month | Low (80 PM) | High (114 PM) |
| --------------------------------------------- | ---------------- | ----------- | ------------- |
| In-house senior eng (~$180K/yr loaded)        | ~$15K            | $1.2M       | $1.7M         |
| Blended product team (eng + PM + QA + DevOps) | ~$22K            | $1.8M       | $2.5M         |
| US consultancy / dev shop                     | ~$30–40K         | $2.4M       | $4.6M         |
| Healthcare-specialist firm (+30–50%)          | ~$35–50K         | $2.8M       | $5.7M         |

**Per-LOC sanity checks** (274K total SLOC):

| Rate                                   | Result |
| -------------------------------------- | ------ |
| $15/LOC (generic enterprise)           | ~$4.1M |
| $25/LOC (regulated vertical)           | ~$6.9M |
| $40/LOC (integration-heavy healthcare) | ~$11.0M |

LOC formulas still **overstate** vs WBS for a monorepo that reuses frameworks and shared packages. Headline range stays WBS-anchored, above blended, in the consultancy band.

### Credible range for current shipped scope

| Tier                                                               | Range           |
| ------------------------------------------------------------------ | --------------- |
| Low (optimistic in-house, reuse frameworks)                        | $1.8M–$2.5M     |
| **Mid (realistic blended team)**                                   | **$3.2M–$4.5M** |
| High (healthcare specialist, full test parity, knowledge transfer) | $5.0M–$6.5M     |

---

## Complexity factors

| Factor                      | Effect            | Quiver                                                                                          |
| --------------------------- | ----------------- | ----------------------------------------------------------------------------------------------- |
| Regulatory compliance       | 1.5–2.5×          | HIPAA, HITRUST scope, central + app-fields KMS, audit logging, SFTP and documents buckets       |
| Domain expertise            | 1.5–3×            | Audiology KPIs, REM fitting, ASI, NOAH/HIMSA formats                                            |
| Vendor integration          | 2–4× on subsystem | Suno HTTP harvest + nightly CSV feed + Sage republish + NOAH KB decode                          |
| Multi-tenancy + org graph   | 1.3–1.5×          | Feature-catalog authz, operating-unit grants, BA/CE, portfolio / investor / practice            |
| Test coverage               | −10–20% risk      | 484 test files, ~29% test LOC (was ~23%)                                                        |
| Documentation               | −5–10%            | Architecture pages, ADRs, in-product operator docs — offsets some knowledge-transfer risk       |
| Incomplete features (stubs) | −5–15%            | Portfolio / practice financial dashboards; Bullseye fleet aggregation                           |
| Single-author bus factor    | +10–20% risk      | Still one primary committer in git history; docs do not remove the key-person premium           |

---

## Moat decomposition

Assets with the highest **avoided rebuild cost** if acquired vs rewritten:

| Rank | Asset                                                         | Avoided cost   |
| ---- | ------------------------------------------------------------- | -------------- |
| 1    | Suno dual-channel ingest + NOAH decode (HTTP + file feed)     | $800K–$1.5M+   |
| 2    | CDR core (visits, billing, devices, provenance, dual ingest)  | $400K–$700K    |
| 3    | HIPAA AWS + SFTP relay + app-fields KMS                       | $250K–$500K    |
| 4    | VCP metric definitions + planner                              | $250K–$500K    |
| 5    | IWMS operational graph                                        | $200K–$400K    |

Generic CRUD (user admin, basic UI shells) is commodity — roughly $300K–$500K of the total and low standalone acquisition value.

---

## Quality / maturity signals

| Signal                         | Status                                                                 | Impact                                    |
| ------------------------------ | ---------------------------------------------------------------------- | ----------------------------------------- |
| Migration discipline           | 109 sequential migrations                                              | Positive                                  |
| Type safety / shared contracts | Dedicated `packages/types`                                             | Positive                                  |
| Infra-as-code                  | Prod + test Terraform; SFTP relay; app-fields CMKs                     | Positive                                  |
| Production deployment          | ECS / Aurora / CloudFront live; Suno file feed and Sage Phase 2c Live  | Positive                                  |
| Feature completeness           | VCP / CDR / IWMS / guest shipped; financial dashboards stubbed         | Neutral (rebuild-to-current, not roadmap) |

---

## Changelog

| Date       | SHA       | Summary                                                                            | Est. range        |
| ---------- | --------- | ---------------------------------------------------------------------------------- | ----------------- |
| 2026-06-23 | `be92146` | Initial valuation                                                                  | $1.5M–$2.0M (mid) |
| 2026-09-12 | `33a5639` | Dual-channel Suno, IWMS, guest/Q, ASI; retire acquisitions                         | $3.2M–$4.5M (mid) |
