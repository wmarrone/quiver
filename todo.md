---
document_type: instructions
title: Quiver Master Task List — how to use
note: >-
  Everything above the horizontal rule is format guidance and examples.
  Real outstanding work lives in the sections below the rule.
---

# Quiver Master Task List

This document tracks outstanding development tasks for Quiver-based tools and infrastructure.

Tasks can be defined inline or reference more detailed documents. Completed tasks stay in the document until they are no longer relevant, at which point they are deleted.

- Detailed task specs (non–Cursor-plan) → [`tasks/`](./tasks/)
- Unfinished or unstarted Cursor plans → [`.cursor/plans/`](./.cursor/plans/)
- See [`tasks/sample-task.md`](./tasks/sample-task.md) for a detailed task document template.

---

## Clinical Data Repository (CDR)

Suno sync, harvest, billing, and NOAH KB import.

- [ ] **CDR patient measure harvest** — mostly complete [plan](.cursor/plans/cdr_patient_measure_harvest_7625b320.plan.md)
  - [ ] Suno: Confirm `/v1/devices/` and `/v1/patients/{id}/noah-sessions/` contracts (pagination, filters, response size) before production ingest
- [ ] Suno: Confirm clinic list path and pagination (`/v1/clinics/` assumed) — [checklist](docs/suno-cdr-patient-sync.md)
- [ ] Suno: Do clinic/user list responses embed a `practice` block for tenant validation?
- [ ] Suno: Is partner sync `/v1/` list + detail only, or is `/api/patients` + `query` supported?
- [ ] Suno: Does patient detail on v1 expose Tier 1–4 fields when the list does not?
- [ ] Suno: Sales/invoices endpoint (create/enrich `cdr_invoice` without CSV)
- [ ] Suno: Products endpoint (resolve `product` id → type/subtype)
- [ ] Suno: Payments endpoint (replace Payments CSV import)
- [ ] Suno: Pagination and practice scoping on new billing endpoints
- [ ] Suno: Status enum documentation matching CSV values
- [ ] Suno: OpenAPI spec
- [ ] Scheduled/nightly harvest worker (EventBridge; today on-demand only)
- [ ] Harvest startup sweeper for runs stuck `running` after API restart
- [ ] S3 archival worker + rehydration API for `raw_payload`
- [ ] Automated org-mismatch integrity job
- [ ] Consume Suno `/api/patients?query=…` overlay in harvest
- [ ] SME mapping for appointment types → Quiver keys
- [ ] `contact_relationship` column on `cdr_patient`
- [ ] Customer org-admin EHR settings UI (platform-only in v1)
- [ ] Role-gated raw JSON visibility in application layer
- [ ] NOAH KB: `includeFittingHistory` flag (FITG + device from export)
- [ ] NOAH KB: Multi-file / zip upload
- [ ] NOAH KB: S3 drop automation
- [ ] NOAH KB: Incremental import by `LastModifiedDate`
- [ ] NOAH KB: Demographics tie-breakers for patients missing DOB in export

## Clinical Review UI

- [ ] Optional: Audiogram demo on ztheme Charts/Components page (v1 audiogram modal is shipped; [plan](.cursor/plans/audiogram_chart_modal_cc912713.plan.md) complete)

## VCP Planner

Org-backed Actual metrics that still show "—" after hydration, plus equilibrium inputs that remain manual-only in v1.

### Org-hydrated metrics — not yet implemented

- [ ] **TNS (`patientTestedNotSoldCount`)** — hydrate Actual from CDR: patients with a completed hearing test in the T3/T12 window who did not purchase HAID within a defined follow-up window; build on [`vcpHearingTestEvents.ts`](apps/api/src/services/vcp/vcpHearingTestEvents.ts) + HAID invoice linkage; wire through API + [`mergePlannerActualsIntoMetrics`](apps/web/src/components/vcp/vcpPlannerMetrics.ts)
- [ ] **ATL (`averageTechLevel`)** — hydrate Actual from HAID line items (average technology tier across units sold in window); blocked on tech-level vocabulary — [`cdr_line_item`](apps/api/src/entities/CdrLineItem.ts) has `type_code`/`subtype_code` only; may need Suno products endpoint or CSV subtype → tier mapping

### Equilibrium Actuals — manual in v1, derivable from org data

- [ ] **CLOSE (`closeRate`)** — derive from CDR: HAID purchases by new-patient cohort members ÷ new-patient opportunities in window (`facts.newPatientCount` + unit/revenue queries)
- [ ] **REP (`repurchaseRate`)** — derive from CDR: HAID repurchases by repurchase-cohort patients ÷ repurchase opportunities (`facts.repurchaseOppCount` + invoice window)
- [ ] **TIME ON EXISTING / TIME NEW HELPED / TIME NEW NOT HELPED** — derive average visit minutes from [`cdr_visit`](apps/api/src/entities/CdrVisit.ts) (`started_at`/`ended_at` or scheduled duration, else appointment-type default); split by new vs existing and helped vs not-helped
- [ ] **AV NEW ACT (`availableNewPatientCount`)** — define data source and hydrate window total (not monthly average); may require product decision (marketing leads vs scheduled pipeline vs external source)

## Bullseye

- [ ] SII-based delta weighting — proprietary algorithm in briefs; not in v1 code

## Identity and authentication

- [ ] Audit-log read API (`GET /api/audit-logs`)
- [ ] Global `GET /api/auth-domains` (per-org route exists)
- [ ] SPA UI for `X-Org-Context` org switching
- [ ] Background Cognito sync queue / scheduled reconciler
- [ ] Retry UX for failed Cognito IdP writes
- [ ] Per-relationship soft delete for org relationships
- [ ] Backfill `AttributeMapping` on IdPs created before migration `1745644800005`
- [ ] Franchisor-specific PHI/access rules and product surfaces
- [ ] Per-practice exclusion under network/franchise relationships (data model TBD)

## Financial dashboards

- [ ] Portfolio rollup financial dashboard
- [ ] Practice financial dashboard — manager persona
- [ ] Practice financial dashboard — provider persona
- [ ] Practice financial dashboard — PCC persona

## Operational

- [ ] Facilities management — ownership, lease, maintenance
- [ ] Equipment management — calibration and certification

## Platform settings

- [ ] **Database-backed platform settings** — unstarted [plan](.cursor/plans/platform_settings_db_d5d40ec5.plan.md) (Suno tunables first; admin UI; TTL cache; env override)

## Infrastructure

AWS, GitHub Actions, Terraform, and operator runbooks.

- [ ] **AWS / GitHub CI/CD** — partially complete [plan](.cursor/plans/00_aws-github-cicd-infra_32eaab02.plan.md)
  - [ ] Author runbooks: `docs/runbooks/{deployment-rollforward-rollback,aurora-restore,incident-response-oncall,migration-release-contract}.md`
  - [ ] AWS: Open SES production access support case (us-east-2); verify recipient emails manually until granted
  - [ ] Document dev/laptop email OTP story in [docs/identity-and-auth-operations.md](docs/identity-and-auth-operations.md) §12 (“Testing email OTP locally”)
- [ ] SNS alert subscription on `quiveradminalerts@arrowaudiology.com` (M365 DL config deferred)
- [ ] Tighten GitHub deploy role IAM (`AdministratorAccess` → scoped; see [infra/modules/iam_github_role/README.md](infra/modules/iam_github_role/README.md))
- [ ] Region scoping on GitHub OIDC roles (deferred in module README)
- [ ] Branch protection on `master` (deferred while solo-dev)
- [ ] Tidy smoke-test placeholder URLs to `api.arwaud.com` in [scripts/README.smoke.md](scripts/README.smoke.md) / [scripts/smoke.ts](scripts/smoke.ts)
- [ ] **CI workflow hardening** — unstarted [plan](.cursor/plans/ci_workflow_hardening_21d75e13.plan.md) (SHA-pin actions, tighten permissions, add Dependabot)
