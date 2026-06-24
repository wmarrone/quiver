# Quiver Codebase — Replacement Cost Valuation

> **As of:** 2026-06-23 · **Git SHA:** `be92146` · **Scope:** functional parity at shipped state
>
> Methodology and refresh instructions: [CODEBASE_VALUATION_MAINTENANCE.md](./CODEBASE_VALUATION_MAINTENANCE.md)

## Summary

| Metric                         | Value                                                            |
| ------------------------------ | ---------------------------------------------------------------- |
| **Mid-range rebuild estimate** | **$1.5M–$2.0M**                                                  |
| **Rebuild effort**             | **35–55 person-months** (~3–4.5 person-years)                    |
| **Total TypeScript SLOC**      | ~108,000                                                         |
| **Highest-cost asset**         | Suno / NOAH CDR adapter                                          |
| **Biggest cost premium**       | HIPAA compliance + audiology domain + vendor reverse engineering |

## What this measures (and what it does not)

This document estimates **replacement cost** — what a competent team would spend to rebuild this codebase from scratch to the same functional and compliance bar.

It is an **asset floor** for build-vs-buy and tech diligence. It is **not**:

- Company enterprise value (EV)
- ARR / revenue multiples
- Sale price or fundraising valuation

---

## Measured size

Counts exclude `node_modules/`, `dist/`, `.turbo/`, and `_sandbox/`.

| Metric                        | Value                                       |
| ----------------------------- | ------------------------------------------- |
| Total SLOC (TypeScript / TSX) | 108,467                                     |
| Production SLOC               | ~83,257                                     |
| Test SLOC                     | 25,210                                      |
| Test-to-code ratio            | ~23%                                        |
| Source files (TS / TSX)       | 967                                         |
| Test files                    | 216                                         |
| DB entities                   | 31                                          |
| DB migrations                 | 44                                          |
| API route modules             | 12                                          |
| API service files             | 78                                          |
| React components              | 106                                         |
| Terraform LOC                 | 6,204                                       |
| External integrations         | Suno EHR, NOAH, Sage (partial), AWS Cognito |

### Breakdown by area

| Area                                   | Files | Lines  |
| -------------------------------------- | ----- | ------ |
| API (`apps/api`)                       | 410   | 50,810 |
| Web (`apps/web/src`)                   | 275   | 30,077 |
| Shared types (`packages/types/src`)    | 99    | 8,142  |
| Shared UI (`packages/core-ui/src`)     | 99    | 9,426  |
| API client (`packages/api-client/src`) | 23    | 2,581  |
| CDR integration layer (excl. tests)    | —     | 6,963  |
| VCP analytics engine (excl. tests)     | —     | 2,207  |
| Bullseye clinical engine (excl. tests) | —     | 1,006  |

---

## Subsystem rebuild estimate (WBS)

Experienced team, greenfield, same scope and HIPAA bar. Person-months (PM) are engineering effort only; add ~30% for test parity at HIPAA-grade confidence.

| Subsystem                                                      | Difficulty  | Est. PM      | Notes                                                               |
| -------------------------------------------------------------- | ----------- | ------------ | ------------------------------------------------------------------- |
| HIPAA AWS infra (Aurora, ECS, Cognito, CloudFront, KMS, audit) | High        | 3–5          | Compliance constraints; not generic Terraform                       |
| Multi-tenant auth + org graph + feature flags                  | High        | 4–6          | Practice / network / investor / portfolio org types                 |
| CDR core (entities, ingestion, provenance, dedup)              | Very high   | 6–8          | 31 entities, harvest pipeline, source capture                       |
| Suno EHR adapter + NOAH clinical decode                        | **Extreme** | 12–18        | Vendor APIs, HIMSA/NOAH XML, billing CSV parsers — **largest moat** |
| VCP analytics (18 KPIs, cohorts, rollups)                      | High        | 4–6          | Audiology funnel math; not generic BI                               |
| Bullseye REM scoring engine                                    | High        | 3–4          | Clinical algorithm + measure parsing                                |
| Acquisitions P&L / valuation UI                                | Medium      | 2–3          | Client-side modeling engine                                         |
| Web app (VCP, clinical, admin, persona shells)                 | Medium–high | 8–12         | 106 components, persona-based navigation                            |
| Shared packages (types, api-client, core-ui)                   | Medium      | 3–4          | Shared contracts across apps                                        |
| **Total**                                                      |             | **35–55 PM** |                                                                     |

---

## Cost ranges

Applied to 35–55 person-months. Rate assumptions are defined in [CODEBASE_VALUATION_MAINTENANCE.md](./CODEBASE_VALUATION_MAINTENANCE.md).

| Scenario                                      | $ / person-month | Low (35 PM) | High (55 PM) |
| --------------------------------------------- | ---------------- | ----------- | ------------ |
| In-house senior eng (~$180K/yr loaded)        | ~$15K            | $525K       | $825K        |
| Blended product team (eng + PM + QA + DevOps) | ~$22K            | $770K       | $1.2M        |
| US consultancy / dev shop                     | ~$30–40K         | $1.0M       | $2.2M        |
| Healthcare-specialist firm (+30–50%)          | ~$35–50K         | $1.2M       | $2.8M        |

**Per-LOC sanity checks** (108K total SLOC):

| Rate                                   | Result |
| -------------------------------------- | ------ |
| $15/LOC (generic enterprise)           | ~$1.6M |
| $25/LOC (regulated vertical)           | ~$2.7M |
| $40/LOC (integration-heavy healthcare) | ~$4.3M |

### Credible range for current shipped scope

| Tier                                                               | Range           |
| ------------------------------------------------------------------ | --------------- |
| Low (optimistic in-house, reuse frameworks)                        | $800K–$1.2M     |
| **Mid (realistic blended team)**                                   | **$1.5M–$2.0M** |
| High (healthcare specialist, full test parity, knowledge transfer) | $2.5M–$3.5M     |

---

## Complexity factors

| Factor                      | Effect            | Quiver                                                                |
| --------------------------- | ----------------- | --------------------------------------------------------------------- |
| Regulatory compliance       | 1.5–2.5×          | HIPAA, HITRUST scope, KMS CMK, audit logging                          |
| Domain expertise            | 1.5–3×            | Audiology KPIs, REM fitting, NOAH/HIMSA formats                       |
| Vendor integration          | 2–4× on subsystem | Suno API + NOAH blob decode                                           |
| Multi-tenancy + org graph   | 1.3–1.5×          | Portfolio / investor / practice relationships                         |
| Test coverage               | −10–20% risk      | 216 test files, ~23% test LOC                                         |
| Documentation               | −5–10%            | Architecture docs, feature registry                                   |
| Incomplete features (stubs) | −5–15%            | Portfolio dashboard, Bullseye aggregation, some Business Suite shells |
| Single-author bus factor    | +10–20% risk      | One primary committer in git history                                  |

---

## Moat decomposition

Assets with the highest **avoided rebuild cost** if acquired vs rewritten:

| Rank | Asset                                                    | Avoided cost |
| ---- | -------------------------------------------------------- | ------------ |
| 1    | Suno + NOAH CDR adapter (~7K+ lines, vendor iteration)   | $500K–$1M+   |
| 2    | VCP metric definitions + query layer (18 audiology KPIs) | $200K–$400K  |
| 3    | HIPAA-compliant AWS footprint (Terraform + ops patterns) | $150K–$300K  |
| 4    | Org graph + auth model (investor / portfolio / practice) | $150K–$250K  |
| 5    | Bullseye REM engine                                      | $100K–$200K  |

Generic CRUD (user admin, basic UI shells) is commodity — roughly $200K–$400K of the total and low standalone acquisition value.

---

## Quality / maturity signals

| Signal                         | Status                                    | Impact                                    |
| ------------------------------ | ----------------------------------------- | ----------------------------------------- |
| Migration discipline           | 44 sequential migrations                  | Positive                                  |
| Type safety / shared contracts | Dedicated `packages/types`                | Positive                                  |
| Infra-as-code                  | Prod + test Terraform stacks              | Positive                                  |
| Production deployment          | ECS / Aurora / CloudFront live            | Positive                                  |
| Feature completeness           | VCP / CDR mature; some dashboards stubbed | Neutral (rebuild-to-current, not roadmap) |

---

## Changelog

| Date       | SHA       | Summary           | Est. range        |
| ---------- | --------- | ----------------- | ----------------- |
| 2026-06-23 | `be92146` | Initial valuation | $1.5M–$2.0M (mid) |
