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

Org-backed Actual metrics that still show "—" after hydration. (No lever is statically manual-only; equilibrium-input cards become editable only when org hydration returns null for that lever.)

### Org-hydrated metrics — not yet implemented

- [ ] **ATL (`averageTechLevel`)** — hydrate Actual from HAID line items (average technology tier across units sold in window); blocked on tech-level vocabulary — [`cdr_line_item`](apps/api/src/entities/CdrLineItem.ts) has `type_code`/`subtype_code` only; may need Suno products endpoint or CSV subtype → tier mapping

## Bullseye

- [ ] SII-based delta weighting — proprietary algorithm in briefs; not in v1 code

## Portfolio work surface (Network hat vs practice data)

Diagnosis and IWMS + clinical fix: [plan](.cursor/plans/portfolio_work_surface_d564f9c3.plan.md). Hat stays Network. IWMS lists stay aggregated from the hat. Practice-owned writes name a child. Clinical sends `X-Org-Context` to **one** practice. Do not set that header globally (it would collapse IWMS portfolio lists).

- [x] **IWMS + clinical** — shipped [plan](.cursor/plans/portfolio_work_surface_d564f9c3.plan.md). Owner picker always visible (zero practices: empty copy, no fake form; one: locked name; many: required select). Location create is Practice → OU → Name. Equipment / contracts / licenses do **not** Network-own unless the user chose Network-wide. Customer clinical practice gate on Clinical Review + Bullseye only (`sessionStorage` keyed by user+hat; cleared on logout, hat-switch, and 401; `resetAllQueries` on practice change including reconcile when the selected slug actually changes; PHI hooks `enabled` + practice in the query key).
- [ ] **Users / Staff — next same-shaped hole.** `POST /api/users` (and staff create, when it ships) bind `org_id` to `effectiveOrgId`. A Network HR user inviting clinic staff creates a **Network member**, not practice staff. Corporate staff on the Network is the valid exception. Honor this in [staff & employment](.cursor/plans/staff_and_employment_module_a2d533fd.plan.md) (`resolveOpsWriteTarget` + practice owner; do not treat the IWMS/clinical plan as having fixed invites).
- [ ] **Portfolio clinical union** — patients/invoices across PHI-reachable practices, row tagged with practice, no identity merge across EHRs. Pick-a-practice ships first; this is a follow-up.
- [ ] **VCP / Archimedes portfolio work surface** — second effort. Aggregation is not the same as IWMS lists or clinical drill-in.
- [ ] **Same-shaped CDR holes not on Clinical Review / Bullseye.** Fee-mapping admin, appointment-type mapping, and workflow patient pickers still query CDR as the Network hat (no practice gate, no customer `X-Org-Context`). Do not “fix” them by sending the header globally — give each surface its own practice context or wait for union. The clinical gate’s blast radius stays those two routes.

## Identity and authentication

- [ ] Audit-log read API (`GET /api/audit-logs`)
- [ ] Global `GET /api/auth-domains` (per-org route exists)
- [x] Customer `X-Org-Context` — **Clinical Review + Bullseye only** (first customer use of the header). Not a global act-as. Not IWMS. Operator `/admin/orgs/:slug` unchanged. See [portfolio work surface](.cursor/plans/portfolio_work_surface_d564f9c3.plan.md). **Do not reopen this as “put the header on every request.”** Shipped constraints (re-derive from the plan, not this checkbox): last-practice `sessionStorage` is user+hat and is cleared on logout, hat-switch, **and 401**; leftover `?practice=` / storage slugs are dropped if not reachable; the gate calls `resetAllQueries` on selected-practice change (picker and reconcile-away-from-a-prior-slug); portfolio PHI hooks stay `enabled: false` until a reachable practice is selected **and** that practice is in the query key. Do not expand CDR to `resolveOpsScope` `IN`.
- [ ] Background Cognito sync queue / scheduled reconciler
- [ ] Retry UX for failed Cognito IdP writes
- [x] Per-relationship soft delete for org relationships
- [ ] Backfill `AttributeMapping` on IdPs created before migration `1745644800005`
- [ ] Per-practice exclusion under network-level support-service relationships (data model TBD)
- [x] Org deactivation soft-deletes incident relationship edges, and reactivation does not restore them
- [ ] Unique index covering single-parent portfolio checks (read-then-write race)
- [ ] Group-unit membership pruning is lossy — reactivating a practice or portfolio edge does not restore pruned composition
- [ ] `RetireFranchiseAndBuyingGroup.down()` is a no-op (vocabulary retirement is irreversible; confirm with compliance)
- [ ] Have `holdingCycleWouldExist` accept an `EntityManager`-style source, then move scenario create onto it so that writer does not keep its own holding query
- [ ] Freeze or inline `edgeDeactivationCounts` in the backfill migration so that migration does not import live application code
- [ ] Return early when deactivating an org that is already deactivated, so a second deactivate does not stamp edges again

## Financial dashboards

- [ ] Portfolio rollup financial dashboard
- [ ] Practice financial dashboard — manager persona
- [ ] Practice financial dashboard — provider persona
- [ ] Practice financial dashboard — PCC persona

## Operational

- [ ] Facilities management — ownership, lease, maintenance
- [ ] Equipment management — calibration and certification

## Infrastructure

AWS, GitHub Actions, Terraform, and operator runbooks.

- [ ] **Prod guest Care/Apex URL env asymmetry (CRAFT-005 / R6.4 / R6.6)** — follow-up, not in the platform-settings change. Test ECS sets `GUEST_CARE_BASE_URL` and `GUEST_APEX_BASE_URL`; prod sets only `GUEST_APP_ORIGINS` and `getGuestCareBaseUrl()` / `getGuestApexBaseUrl()` infer via `.includes('care.')` / `.includes('apex.')`. Add the two named vars to [`infra/envs/prod/ecs_service.tf`](infra/envs/prod/ecs_service.tf) (same as test), then stop the string-match fallback outside local/dev. Update identity §10.1, operations §11.2, and `apps/api/.env.example` in the same change so the list matches the task defs.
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
