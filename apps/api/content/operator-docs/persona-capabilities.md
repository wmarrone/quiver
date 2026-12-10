# Quiver — Capabilities by Persona

> **As of:** 2026-12-01 · **Status:** Living reference — kept in sync with shipped capabilities.

> **Purpose:** Presentation source material describing what the Quiver platform (by Arrow Audiology)
> can do today, organized by the people we build for. This is a capability catalog, not a technical
> design. Where a capability is designed but not yet shipped, it is marked **(planned)**.
>
> **How this was assembled:** Cross-referenced from the platform's own documentation and shipped code
> — the persona/app/system registry (`docs/registry/`), the feature catalog (`@quiver/types`), the
> features/roles/shells model, the Clinical Data Repository, identity & auth, questionnaire and guest
> platforms, and the Bullseye / Arrow Speech Index clinical engines.
>
> **Reading guide:** Capabilities are controlled by **features** (per-org, per-role) rather than a
> monolithic "app" gate. The same person can wear multiple hats across organizations, and what they
> see is the **union** of features enabled for their roles. See [Platform foundation](#platform-foundation-shared-across-personas)
> for the cross-cutting groundwork every persona depends on.

<!--
  ┌─────────────────────────────────────────────────────────────────────────┐
  │ MAINTENANCE NOTE FOR AI AGENTS & CONTRIBUTORS                            │
  └─────────────────────────────────────────────────────────────────────────┘

  This document is a curated, human-facing capability catalog — NOT auto-generated.
  Keep it accurate whenever platform capabilities change. Update it when you:

    • Add/remove/rename a feature key in packages/types/src/featureCatalog.ts
      (or change defaults in featureAccessDefaults.ts) — reflect it in the
      per-persona tables AND the "Feature catalog reference" table.
    • Ship a capability previously marked "(planned)" — flip it to "Shipped".
    • Add a new persona (docs/registry/personas.md), app (registry/apps.md),
      or external system (registry/systems.md) — add/adjust the matching section.
    • Add a new delivery surface under apps/ — update "Delivery surfaces (apps)".
    • Change a clinical engine's behavior (Bullseye, Arrow Speech Index) or the
      CDR/ingest surfaces — reflect it in the relevant persona tables.

  How to update:
    1. Treat the code + docs as the source of truth (registry, featureCatalog.ts,
       featureAccessDefaults.ts, and the docs listed under "Sources" at the bottom).
       If prose disagrees with code, the code wins.
    2. Preserve the Status convention: "Shipped" vs "(planned)". Only mark
       "Shipped" when it is actually available in the product.
    3. Bump the "As of" date above to the date of your edit.
    4. Keep it lean and presentation-friendly (tables + short bullets); this is
       source material for decks, not an exhaustive spec — link to deeper docs
       rather than duplicating them.
-->

---

## The personas at a glance

| Persona                                                 | Who they are                        | Headline capabilities                                                                     |
| ------------------------------------------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------- |
| **Patient** (`p:Patient`)                               | Receives hearing care               | Guest intake & questionnaires (Arrow Care), verified access to their own forms            |
| **Hearing Care Provider** (`p:HCP` → `p:AUD` / `p:HIS`) | Clinical staff at the point of care | Clinical Data Review, Bullseye REM fit scoring, Arrow Speech Index, unified patient chart |
| **Patient Care Coordinator** (`p:PCC`)                  | Front office                        | Clinical Data Review, patient/visit/invoice search, guest workflow packets                |
| **Regional Manager** (`p:Manager`)                      | Oversees multiple clinics           | Everything a provider/PCC sees plus user & location management (can be unit-scoped)       |
| **Back-office Finance** (`p:Finance`)                   | Billing & reconciliation            | Billing/payments ingest & review, fee mappings, financial dashboards, Sage export         |
| **Executive / Owner** (`p:Exec`)                        | Cross-clinic strategy & M&A         | Portfolio dashboards, Value Creation Plans                                                |
| **Investor** (`p:Investor`)                             | View-only stakeholder               | Read-only portfolio & financial rollups — **no PHI/clinical access**                      |
| **Acquisition / Integration** (`p:Integrator`)          | Onboards acquired practices         | EHR/NOAH ingest, org graph modeling, billing backfill, data-fidelity tooling              |
| **Operations Support** (`p:OpsSupport`)                 | Facilities & assets                 | Facilities (lease/ownership/maintenance) and equipment/calibration management             |
| **Human Resources** (`p:HR`)                            | People operations                   | User/membership management across orgs (via org-admin tooling)                            |
| **System Administrator** (`p:SysAdmin`)                 | Platform operator (Tech Core)       | Org graph, identity/auth, feature access, EHR connections, impersonation, audit           |

Legend used below: **Shipped** = available in the product today · **(planned)** = designed/roadmapped,
not in v1 · **Standard / Proprietary (Arrow)** on clinical items indicates industry-standard vs.
Arrow-defined methodology.

---

## Platform foundation (shared across personas)

The groundwork that makes every persona capability possible.

- **Multi-organization tenancy & relationship graph.** Every user, location, and clinical record
  belongs to an organization with a type (Platform, Audiology Practice, ENT Practice, Network,
  Investor, Support Service). Orgs connect via typed relationships
  (Portfolio, Support Service, Stakeholder, Holding) that drive who can see
  and do what — traversed with no hop cap for network-of-networks roll-ups.
- **One login, many hats.** A single identity can hold memberships in multiple orgs with different
  roles; access is the union of features across those roles, with an in-session org switcher.
- **Customer-branded SSO.** Sign-in routes each customer's staff to their own identity provider
  (Google Workspace, Microsoft Entra, Okta/OIDC, SAML, or Quiver-hosted username/password) with no
  per-customer code, plus just-in-time (JIT) user provisioning per auth domain.
- **Features-only access model.** Capabilities are stable feature keys with per-org-type/role
  **defaults** and optional **per-org overrides** (precedence: role override → org-wide override →
  default → off).
- **Three web shells.** The UI reframes itself by org type: **Operator** (Quiver staff), **Practice**
  (audiology/ENT), and **Portfolio** (networks, investors, support services, etc.).
- **Cross-org access with PHI safety.** Access levels resolve to `full` / `read` / `restricted`;
  any path that reaches an org only through a **Stakeholder** (investor) edge forces
  `canAccessPhi = false`, so investors get financials but never clinical data.
- **Clinical Data Repository (CDR).** A single tenant-scoped home for clinic sites, vendor staff,
  patients, insurance policies, visits, devices, invoices, line items, payments, and structured
  audiologic measurements — with full provenance (every import run and every unique payload version
  tracked) and stable public slugs.
- **Integrations.** Suno EHR/OMS (ingestion-only), NOAH clinical device data (read-only), Sage
  accounting (export-first). Comparable EHR/GL vendors (Sycle, CounselEAR, Blueprint, Auditdata,
  QuickBooks) are modeled for acquisitions.
- **Questionnaire & guest-access platform.** One schema standard (seven question types, conditional
  logic, declarative + pluggable scoring, versioning) delivered to accountless guests via magic links
  with configurable identity verification.
- **HIPAA/HITRUST-grade audit trail.** Every authenticated action — login, role change, cross-org
  denial, impersonation start/stop, feature changes, clinical ingest — is recorded with who, what,
  when, where, and on whose behalf. Deployed to region-locked (`us-east-2` / `us-west-2`),
  CMK-encrypted AWS infrastructure.

---

## Patient — `p:Patient`

Receives hearing care; interacts through patient-facing and guest surfaces.

**Delivery surface:** **Arrow Care** (`care.arrowaud.io`) — accountless guest app on the INFRA-40
guest-access platform.

| Capability                                    | Status             | Notes                                                                                  |
| --------------------------------------------- | ------------------ | -------------------------------------------------------------------------------------- |
| Open an intake packet from a magic-link email | Shipped            | Claim link → verify → complete forms checklist                                         |
| Identity verification before PHI forms        | Shipped            | Policies: link-only, email OTP, knowledge factor (DOB + last-4 phone vs. CDR), or both |
| Complete questionnaires / intake forms        | Shipped            | Save drafts and submit; validation and scoring on submit; submitted items lock         |
| Standardized hearing instruments              | (planned)          | THI, DHI, Mini-Cog seeded as drafts pending licensing clearance                        |
| Patient Timeline & Care Report                | (planned)          | Clinical Suite surfaces (incl. Care Report consuming Arrow Speech Index)               |
| Surveys / outcomes over time                  | Shipped (platform) | Questionnaire responses are immutable, version-pinned for longitudinal tracking        |

---

## Hearing Care Provider — `p:HCP` (Audiologist `p:AUD` / Hearing Instrument Specialist `p:HIS`)

Clinical staff who see patients, fit devices, and review outcomes. Works in the **Practice** shell.
Charts stay practice-wide even when the user is unit-scoped on business surfaces (a unit-scoped
provider with `cdr.clinical-review.read` can open another unit’s patients inside the same covered entity).

**Feature keys:** `cdr.clinical-review.read`, `bullseye.viewer`, `financial.dashboard.practice`
(default-on for practice provider role).

### Clinical Data Review (unified chart)

| Capability                                   | Status  | Notes                                                                                                 |
| -------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------- |
| Search & browse patients synced from the EHR | Shipped | `/clinical-review`; demographics, policies, visits, devices, measures                                 |
| Patient detail with full clinical context    | Shipped | Insurance policies, visit history, hearing devices, audiologic measures, invoices, payments           |
| Structured audiologic measures               | Shipped | Audiogram (AUDG), real-ear (REMS), tympanometry (TYMP), speech (SPCH) from Suno API or NOAH KB import |
| PHI-gated access                             | Shipped | Requires `canAccessPhi` on the principal                                                              |

### Bullseye — REM fitting accuracy

| Capability                              | Status  | Notes                                                                          |
| --------------------------------------- | ------- | ------------------------------------------------------------------------------ |
| Bullseye Viewer score                   | Shipped | REIG @ ~65 dB SPL vs. NAL-NL2 targets; visual bullseye + per-frequency deltas  |
| Over/under-fit banding & severity rings | Shipped | Low/mid/high bands, highlighted worst band — **Proprietary (Arrow)** weighting |
| Measurement preview & data-gap guidance | Shipped | Shows what's missing before compute; target fallback from prior REM session    |
| Counseling context per patient          | Shipped | Where the fit is over/under target, both ears pooled                           |

### Presenter mode (two-screen counseling)

| Capability                             | Status    | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------------------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Patient display on a second monitor    | (planned) | Start display from the patient page; the provider chooses what the patient sees. An operator acting as another user can start one only as that user. Base only: built-in test screens, no real counseling screens yet (hidden in production).                                                                                                                                                                                                                                                   |
| Automatic clearing and session history | (planned) | The display clears on sign-out, org switch, acting-as change, or a different patient, and on timeouts. Display sessions list what was shown, for how long, and who was being acted as. No new feature key.                                                                                                                                                                                                                                                                                      |
| Visit counseling workspace (spine)     | (planned) | Visit-scoped counseling workspace (`/clinical-review/:patientSlug/visits/:visitSlug`) with embedded display controls, step rail, prior evaluation summary, and medical referral hold carry-forward; gated behind `platform.care_visit_workspace` (off by default).                                                                                                                                                                                                                              |
| Unaided results & counseling outcome   | (planned) | Read-only unaided audiogram summary, Speech Access Score (`p02-unaided-results` wall screen), and `resultsOutcome` counseling capture with carried-forward medical clearance and referral-removal safeguards; gated behind `platform.care_visit_workspace`. Operators acting as another user cannot clear a referral hold or mark one entered in error (`403`).                                                                                                                                 |
| Staff review of intake flags           | (planned) | Visit-scoped Intake step panel showing read-only Suno intake snapshot metadata (without DSSI-11 screener output), red-flag callout, read-only demographic differences, consent status, staff review stamp, and soft medical referral hold/clearance controls; gated behind `platform.care_visit_workspace`. Operators acting as another user can record holds or mark intake reviewed (stamped with both real and acted-as names) but cannot clear a hold or mark one entered in error (`403`). |

### Practice financial dashboard

| Capability                                     | Status  | Notes                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Month-to-date invoiced / delivered / collected | Shipped | `/financial/practice`; location time zone; unit grants prune the money total. Requires a nonclinical grant (`practice` or `units`) — membership `none` is 403, same as planner actuals. Money cards only — no patient rows.                                                                                      |
| Metric definitions                             | Shipped | `/definitions`. Three-column dependency map (KPIs, Datapoints, Rules) defaulting to the Performance 4-5 filter, with Care 4-5 and All definitions toggles, facet filters, detail panel, read-only what-breaks preview, and CSV spreadsheet export. Shown when any VCP or financial dashboard feature is visible. |
| Triage worklists                               | Shipped | Operational → `/operational/triage-worklists`; undelivered devices, stuck appointments, missing serial. Same `financial.dashboard.practice` key; only when `canAccessPhi` is true.                                                                                                                               |

### Arrow Speech Index (ASI)

| Capability                             | Status  | Notes                                                                                         |
| -------------------------------------- | ------- | --------------------------------------------------------------------------------------------- |
| 0–100 speech-audibility index          | Shipped | ANSI S3.5 SII core with one-third-octave robustness; unaided / aided-to-target / actual-aided |
| Binaural headline + per-ear scores     | Shipped | Better-ear glimpsing method                                                                   |
| Count-the-dots audiogram overlay       | Shipped | Live, data-driven speech-audibility teaching visualization                                    |
| Strict ANSI SII reference & coverage % | Shipped | Transparency on measured vs. estimated vs. missing bands                                      |

_Scope note: `p:AUD` (broader diagnostic scope) and `p:HIS` (fitting/dispensing) share the same
shipped clinical tooling today; feature access is where scope-of-practice limits would be applied._

---

## Patient Care Coordinator — `p:PCC`

Front office: scheduling, intake, follow-up. Works in the **Practice** shell.
Same clinical residual as `p:HCP`: CDR stays practice-wide; unit grants only narrow non-clinical nav.

**Feature keys (default-on):** `cdr.clinical-review.read`, `bullseye.viewer`,
`financial.dashboard.practice`; guest workflows via `guest-workflow-access` (override/pilot).

| Capability                                | Status          | Notes                                                                                                       |
| ----------------------------------------- | --------------- | ----------------------------------------------------------------------------------------------------------- |
| Patient / visit search & review           | Shipped         | Same Clinical Data Review surface as providers                                                              |
| Invoice & line-item browse                | Shipped         | Org-wide invoice browse; filter by patient, location, or staff; line-item detail (CPT, tax, cost, paid)     |
| Payments view                             | Shipped         | Payments tab and per-patient payments card                                                                  |
| Send guest intake / questionnaire packets | Shipped (pilot) | Create assignments, issue magic links, manage packets (`guest-workflow-access`)                             |
| Build marketing support lists from CDR    | (planned)       | Preview, run, and CSV export (`marketing.support_lists`; disabled by default; no platform_admin auto-grant) |
| Appointment-type reference                | Shipped         | Appointment types synced per clinic from the EHR                                                            |
| Practice financial dashboard              | Shipped         | Month-to-date invoiced, delivered, and collected by location (money only)                                   |
| Triage worklists                          | Shipped         | Operational → Triage worklists when PHI is allowed (`financial.dashboard.practice`)                         |

---

## Regional Manager — `p:Manager`

Oversees multiple clinic locations. **Organization admin** + optionally clinical provider. Practice
shell (or Portfolio if managing a network org). **May be unit-scoped:** the same persona can hold
`is_admin` for Riverton only and never see Lakeside on IWMS, user admin, or planner actuals. Clinical
review stays practice-wide (accepted residual — see [IWMS §2a](iwms-operations-and-portfolio-scoping.md)).

**Feature keys (default-on for practice manager):** all provider/PCC clinical features **plus**
`org-admin.users.manage`, `org-admin.locations.manage`, `financial.dashboard.practice`, and
VCP where enabled.

| Capability                         | Status  | Notes                                                                                                        |
| ---------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------ |
| Everything providers & PCCs can do | Shipped | Clinical review, Bullseye, ASI, invoices/payments                                                            |
| Manage users in the organization   | Shipped | Invite, edit, deactivate; set admin/provider flags; assign locations                                         |
| Manage clinic locations            | Shipped | Create/edit/deactivate sites (Practice shell)                                                                |
| Suggest schedule setup from visits | Shipped | Provider hours wizard: confirm providers, door hours, opened-on, type maps, assignments                      |
| Practice financial dashboard       | Shipped | Month-to-date invoiced / delivered / collected for granted clinics (unit scope prunes the total); money only |
| Triage worklists                   | Shipped | Operational → Triage worklists when PHI is allowed                                                           |
| Portfolio financial dashboard      | Shipped | When operating a Network org (`financial.dashboard.portfolio`)                                               |
| Value Creation Plan (VCP)          | Shipped | Calculator + org-scoped planner hydrated from billing actuals                                                |
| Spot clinics needing attention     | Shipped | Dashboard roll-ups across locations                                                                          |

---

## Back-office Finance — `p:Finance`

Accounting, billing, reconciliation. Practice or Portfolio shell depending on org.

**Feature keys:** `financial.dashboard.practice` / `financial.dashboard.portfolio`;
`cdr.clinical-review.read` for billing detail; VCP where enabled.

| Capability                                | Status                        | Notes                                                                                                       |
| ----------------------------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Import billing (Line Items CSV)           | Shipped                       | Break-glass under Data file imports; nightly `sale` / `line_item` is the bulk path; update-only after remap |
| Import payments (CSV)                     | Shipped                       | Break-glass under Data file imports; nightly `payment` / `refund` is the bulk path                          |
| API line-item sync                        | Shipped                       | Attach/update line items on existing invoices via Suno harvest                                              |
| Invoice / line-item / payment review      | Shipped                       | Org-wide browse with filters; CPT, tax, cost, paid amounts                                                  |
| Fee mappings                              | Shipped                       | CPT / procedure fee mapping configuration                                                                   |
| Adjustment type mapping                   | Shipped                       | Practice labels for price concession, write-off, and negotiated rate. Other stays unmapped.                 |
| Reporting hours configuration             | Shipped                       | Per-clinic reporting hours feeding VCP capacity, not month-to-date dollars                                  |
| Practice & portfolio financial dashboards | Shipped                       | Month-to-date invoiced, delivered, and collected (money only)                                               |
| Triage worklists                          | Shipped                       | Operational → Triage worklists when PHI is allowed (`financial.dashboard.*`)                                |
| Reconciliation to source                  | Shipped                       | Provenance on every capture; re-runnable imports; overlapping ranges dedupe                                 |
| Sage / GL export                          | Export-first (planned import) | Quiver → Sage export first; read/import later                                                               |

---

## Executive / Owner — `p:Exec`

Cross-clinic strategy, growth, and M&A — operates _in_ the system. Portfolio shell.

**Feature keys:** `financial.dashboard.portfolio`, `vcp.calculator`, `vcp.planner`.

| Capability                             | Status                    | Notes                                                                          |
| -------------------------------------- | ------------------------- | ------------------------------------------------------------------------------ |
| Portfolio financial dashboard          | Shipped                   | Cross-clinic month-to-date invoiced / delivered / collected                    |
| Value Creation Plan (VCP) calculator   | Shipped                   | Modeling tool (platform-standalone capable)                                    |
| VCP planner                            | Shipped                   | Org-scoped plan hydrated with actuals from billing data                        |
| Model the org graph for M&A            | Shipped                   | Networks, holdings, portfolio/support edges, overlay collections (edges-first) |
| Read-only investor packs / collections | Shipped/(planned overlay) | Overlay grouping for reporting is a last-resort primitive                      |

---

## Investor — `p:Investor`

Ownership/funding stakeholder; **view-only**, does not operate in the system. Portfolio shell.

**Access posture:** Business-read only. An investor home enters the authorized financial tree at any
depth: stakeholder targets that investor sources, then those targets' portfolio and holding
descendants. The tree has no numeric hop cap, stops at a support-service organization, and a
deactivated org bridges nothing. A stakeholder edge grants only its source. `canAccessPhi` stays
false when every path includes a stakeholder edge. The investor switch is that tree, and the home
stays read-only. Every aggregate category in the tree stays available. Patient demographic and
clinical details stay off stakeholder-reached practices. Clinical tooling is **off by default**.
The New organization wizard locks Investor access families to financial-only (no clinical, no
operational).

Network users (not this persona) can receive clinical features when their Network’s access families
include Clinical and they open an owned practice (`X-Org-Context`). A network or holding admin
keeps writes and patient routes on portfolio and holding paths. A network that sources a stakeholder
edge stays read-only on that subtree. `canAccessPhi` stays true on portfolio and holding paths.
Investor paths do not. IWMS `resolveAccess` has no hop cap; financial entry is a separate walk.

| Capability                       | Status            | Notes                                                                                                   |
| -------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------- |
| Portfolio financial dashboard    | Shipped           | Every aggregate category in the authorized tree; patient details stay off stakeholder-reached practices |
| VCP read                         | Shipped           | `vcp.*` available to investor roles by default                                                          |
| Self-serve results & performance | Shipped           | No dependence on others for updates                                                                     |
| Clinical / PHI screens           | Blocked by design | Stakeholder-only paths force PHI off; clinical features default-off                                     |

---

## Acquisition / Integration — `p:Integrator`

Onboards acquired practices; smooth data + ops integration. Typically operates with platform-operator
support.

| Capability                                                                         | Status         | Notes                                                                                                  |
| ---------------------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------ |
| Connect a practice EHR (Suno)                                                      | Shipped        | Set/rotate bearer token (KMS-encrypted DB column), test connection, verify practice id                 |
| On-demand incremental & full sync                                                  | Shipped        | "Refresh API data" (incremental) and "Break-glass full harvest"; per-kind watermarks and run summaries |
| Ingest clinics, staff, appt types, patients, policies, visits, devices, line items | Shipped        | Ordered harvest so references resolve                                                                  |
| Backfill appointment history from a date                                           | Shipped        | Up to 10-year lookback, windowed background job                                                        |
| Suggest schedule setup from visits                                                 | Shipped        | After sync: Provider hours → Suggest from appointments (providers, site hours, type maps, assignments) |
| Bulk clinical-measure sync (org-wide)                                              | Shipped        | "Sync all clinical measures" — NOAH history per patient in batches                                     |
| NOAH KB XML import                                                                 | Shipped        | Bulk-hydrate AUDG/REMS/TYMP/SPCH without API throttling; GUID/name+DOB matching                        |
| Billing & payments backfill                                                        | Shipped        | Nightly feed is bulk; UI-report Line Items / Payments CSV stay break-glass (collapsed)                 |
| Model acquired structures                                                          | Shipped        | Multiple EHR instances → practice orgs grouped under Networks; practice-group flag                     |
| Data-fidelity tooling                                                              | Shipped (docs) | Vendor code-set → Quiver vocabulary mapping; NOAH/Suno fidelity references                             |
| Comparable-vendor readiness                                                        | Modeled        | Sycle, CounselEAR, Blueprint, Auditdata, QuickBooks categorized for planning                           |

---

## Operations Support — `p:OpsSupport`

Manages clinic facilities — real estate/leases, utilities, equipment & assets. **IWMS** product.

**Feature keys:** `operational.facilities.manage`, `operational.equipment.manage`, `operational.staff.manage`.

| Capability                    | Status    | Notes                                                                                                                           |
| ----------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Facilities management         | Shipped   | Track ownership, lease, and maintenance for practice locations                                                                  |
| Equipment / asset management  | Shipped   | Audiology & related equipment with financial history, calibration, certification                                                |
| Staff & licensure management  | (planned) | Track provider NPI numbers, state licenses, upcoming renewals, and org-scoped license copy uploads (`operational.staff.manage`) |
| Central facilities/asset view | Shipped   | Replaces scattered per-clinic tracking                                                                                          |
| Utilities / lease tracking    | Shipped   | Part of IWMS facilities scope                                                                                                   |
| External credentials          | Shipped   | Secure portal username/password on vendors, contracts, locations, etc. (`facilities.manage` / equipment host)                   |

---

## Human Resources — `p:HR`

Corporate people ops — hiring, onboarding, records across clinics.

| Capability                    | Status    | Notes                                                                                      |
| ----------------------------- | --------- | ------------------------------------------------------------------------------------------ |
| Manage users & memberships    | Shipped   | `org-admin.users.manage`; invite, edit, deactivate, assign locations, set flags            |
| Multi-org membership handling | Shipped   | One person, many org memberships/roles (per §"one login, many hats")                       |
| JIT onboarding via SSO        | Shipped   | New staff auto-provisioned on first federated login (per auth domain)                      |
| Dedicated HR records module   | (planned) | People data consolidation across acquired practices is a stated goal, not a shipped module |

---

## System Administrator — `p:SysAdmin` (Platform operator)

Platform org (Tech Core); `is_admin` member of the Platform org. **Operator** shell. Operator tools
are gated as platform-operator in the API (not feature-flagged).

| Capability                                 | Status  | Notes                                                                                          |
| ------------------------------------------ | ------- | ---------------------------------------------------------------------------------------------- |
| Create/edit/deactivate organizations       | Shipped | Full org lifecycle                                                                             |
| Manage org relationships (the graph)       | Shipped | Portfolio/Support/Stakeholder/Holding; cycle detection                                         |
| Manage auth domains & identity providers   | Shipped | Create/verify/edit; enable JIT; trigger Cognito reconciliation                                 |
| Feature Access administration              | Shipped | Edit per-org-type/role defaults and per-org overrides; grouped by clinical vs. business family |
| EHR connection management                  | Shipped | Bearer tokens, test connection, run syncs, watermarks, data-file imports                       |
| Clinical Data Review for any practice      | Shipped | Via `/admin/orgs/{slug}/clinical-review` (`X-Org-Context`)                                     |
| Questionnaire catalog & QA                 | Shipped | Create/publish/deprecate versions; admin test runner; guest test assignments                   |
| Bullseye Viewer & Simulator (tuning)       | Shipped | Simulator with tunable weights/breakpoints; Viewer operator overrides                          |
| Acquisitions / VCP standalone tools        | Shipped | `platformStandalone` features appear under operator "Tools" nav                                |
| Impersonate user                           | Shipped | Session-backed; resolves target's full feature access; start/stop audited                      |
| Audit trail review                         | Shipped | Structured who/what/when/where + acting-on-behalf-of records                                   |
| Operate "as" another org (`X-Org-Context`) | Shipped | Any active org for platform admins                                                             |
| Suggest practice schedule setup            | Shipped | Provider hours → Suggest from appointments, for a practice via `X-Org-Context`                 |

---

## Delivery surfaces (apps)

| App                                      | Product                   | Primary personas                                                 | What it delivers                                                              |
| ---------------------------------------- | ------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| **Quiver Web** (`apps/web`)              | Clinical + Business Suite | HCP, PCC, Manager, Finance, Exec, Investor, OpsSupport, SysAdmin | The main operator/practice/portfolio application (all authenticated surfaces) |
| **Arrow Care** (`apps/care`)             | Clinical Suite            | Patient                                                          | Accountless patient guest intake & questionnaires                             |
| **Arrow Apex** (`apps/apex`)             | Business Suite            | External consulting clients/prospects                            | Accountless consulting-client questionnaires/intake                           |
| **Integrations** (`apps/api` connectors) | Integrations              | Integrator (internal)                                            | Suno / NOAH / Sage pipelines                                                  |
| **ztheme** (`apps/ztheme`)               | — (internal)              | Engineering                                                      | Component/style guide                                                         |

---

## Feature catalog reference

The stable capability keys behind the tables above (from `@quiver/types` `featureCatalog.ts`).
Defaults are enabled per org-type and role; every cell can be overridden per organization.

| Feature key                     | Label                             | Family / nav         | Default-on for                                                                                                                |
| ------------------------------- | --------------------------------- | -------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `cdr.clinical-review.read`      | Clinical Data Review              | Clinical             | practice manager / provider / PCC                                                                                             |
| `bullseye.viewer`               | Bullseye Viewer                   | Clinical             | practice manager / provider / PCC                                                                                             |
| `bullseye.simulator`            | Bullseye Simulator                | Clinical             | platform (standalone)                                                                                                         |
| `financial.dashboard.practice`  | Practice dashboard                | Financial            | practice manager / provider / PCC — also unlocks Operational → Triage worklists (PHI)                                         |
| `financial.dashboard.portfolio` | Portfolio dashboard               | Financial            | org admin / user (incl. investor, support service) — also unlocks Operational → Triage worklists (PHI)                        |
| `vcp.calculator`                | VCP Calculator                    | Financial            | customer roles; platform standalone — Plans list is a companion destination (empty plans when ops scope is empty)             |
| `vcp.planner`                   | VCP Planner (from clinic actuals) | Financial            | customer roles — Plans → From clinic actuals; no standalone planner page                                                      |
| `org-admin.users.manage`        | Manage users                      | Admin                | org admin / practice manager                                                                                                  |
| `org-admin.locations.manage`    | Manage locations                  | Admin                | practice manager                                                                                                              |
| `operational.facilities.manage` | Facilities management             | Operational          | practice manager / org admin / user                                                                                           |
| `operational.equipment.manage`  | Equipment management              | Operational          | practice manager / org admin / user                                                                                           |
| `operational.staff.manage`      | Staff management                  | Operational (Staff)  | practice manager / network org admin (per-person assignment required on regular Networks; off for Support Service / Investor) |
| `guest-workflow-access`         | Guest workflow access             | Clinical (Workflows) | pilot orgs via override (disabled by default)                                                                                 |
| `marketing.support_lists`       | Support lists                     | Business (Marketing) | pilot orgs via Feature Access (disabled by default; no platform_admin auto-grant)                                             |

_Operator tools (org/relationship/auth-domain/feature-access administration, EHR connections,
questionnaire catalog, impersonation) are **not** feature-flagged — they are gated as platform
operator in the API._

---

## External systems

| System                                  | Category             | Status                    | Direction                   | Sensitivity     |
| --------------------------------------- | -------------------- | ------------------------- | --------------------------- | --------------- |
| **Suno**                                | Audiology EHR/OMS    | Active                    | Inbound ingestion-only      | PHI + financial |
| **NOAH**                                | Clinical device data | Active                    | Read-only at source         | PHI             |
| **Sage**                                | Accounting / GL      | Active                    | Export-first (import later) | Financial       |
| Sycle, CounselEAR, Blueprint, Auditdata | Audiology EHR/OMS    | Comparable (acquisitions) | —                           | PHI + financial |
| QuickBooks                              | Accounting / GL      | Comparable (acquisitions) | —                           | Financial       |

---

## Sources

Registry: [`docs/registry/personas.md`](registry/personas.md), [`apps.md`](registry/apps.md),
[`systems.md`](registry/systems.md). Access model:
[`docs/features-roles-and-shells.md`](features-roles-and-shells.md),
[`identity-and-auth-operations.md`](identity-and-auth-operations.md),
[`org-multi-capacity-and-lifecycle.md`](org-multi-capacity-and-lifecycle.md). Clinical:
[`bullseye-clinical.md`](bullseye-clinical.md),
[`arrow-speech-index-clinical.md`](arrow-speech-index-clinical.md),
[`clinical-data-repository-operations.md`](clinical-data-repository-operations.md),
[`cdr-ingest-and-clinical-review-operations.md`](cdr-ingest-and-clinical-review-operations.md),
[`noah-kb-export-import.md`](noah-kb-export-import.md),
[`care-presenter-operations.md`](care-presenter-operations.md). Guest/questionnaires:
[`questionnaire-platform.md`](questionnaire-platform.md),
[`guest-workflow-platform.md`](guest-workflow-platform.md). Feature catalog:
`packages/types/src/featureCatalog.ts`, `featureAccessDefaults.ts`.
