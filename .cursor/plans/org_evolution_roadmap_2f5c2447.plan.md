---
name: Org evolution roadmap
overview: Implementation roadmap for the org multi-capacity / lifecycle design already documented on `feature/org-evolution-for-biz-focus`. Backend tenancy (memberships API, CrossOrgAccessResolver, portfolio soft-delete) is largely done; Phases 0–2 (docs + admin UX + feature families) are shipped. Remaining work is relationship hardening, collections overlay, deal CRM, and IWMS.
todos:
  - id: phase-0-docs-config
    content: "Phase 0: Ops cookbook/decision tree + Arrow graph/auth-domain/multi-hat configuration"
    status: completed
  - id: phase-1a-memberships-ui
    content: "Phase 1A: User detail Memberships tab + SPA hooks over existing memberships API"
    status: completed
  - id: phase-1b-scenario-wizard
    content: "Phase 1B–1C: Scenario org wizard + richer relationship guidance/warnings"
    status: completed
  - id: phase-1d-working-as
    content: "Phase 1D: Persistent Working-as switcher + X-Org-Context picker with distinct copy"
    status: completed
  - id: phase-2-feature-families
    content: "Phase 2: productFamilyForFeature() + Feature Access UI regroup + default review"
    status: completed
  - id: phase-4-rel-hardening
    content: "Phase 4: Soft-delete all relationship contexts, support_service_subtype, exclusions"
    status: pending
  - id: phase-3-collections
    content: "Phase 3: Collection entities/API + CrossOrgAccessResolver integration + admin UI"
    status: pending
  - id: phase-5-deal-crm
    content: "Phase 5: Deal/earnout/integration checklist entities and UI (not patient crmSegment)"
    status: pending
  - id: phase-6-iwms
    content: "Phase 6: Location-scoped facilities/equipment persistence behind existing feature keys"
    status: pending
isProject: false
---

# Org multi-capacity implementation plan

Source of truth: [docs/org-multi-capacity-and-lifecycle.md](docs/org-multi-capacity-and-lifecycle.md) (Phases 0–6). This plan sequences that delivery against what already exists in the repo.

```mermaid
flowchart LR
  p0[Phase0 ConfigDocs]
  p1[Phase1 AdminUX]
  p2[Phase2 FeatureFamilies]
  p3[Phase3 Collections]
  p4[Phase4 RelHardening]
  p5[Phase5 DealCRM]
  p6[Phase6 IWMS]
  p0 --> p1
  p1 --> p2
  p1 --> p3
  p1 --> p4
  p3 --> p5
  p4 --> p5
  p1 --> p6
  p4 --> p6
```

**Already done (do not rebuild):** multi-hat membership CRUD API, active-org session + `/auth/select-org`, `CrossOrgAccessResolver` graph BFS, portfolio soft-delete + `includeDeactivated` API, feature/nav catalog, Support Service / Stakeholder pairing rules.

**Shipped in repo (Phases 0–2):** ops cookbook/decision tree/Arrow checklist; Memberships tab + hooks (auth-domain–gated add/nav); scenario org wizard; relationship copy/BA explainer/Network wrapper tip; account-menu Working as (non-platform); `productFamilyForFeature` + Feature Access family grouping + investor/support_service default review; Vite proxy bypass for SPA `/auth/select-org` + `/auth/initiate`.

---

## Phase 0 — Docs + Arrow graph (config-only) — DONE (docs)

**Outcome:** Real Arrow tenancy modeled with zero new product code; ops can assign hats via API.

- [x] Expand the scenario cookbook into [docs/identity-and-auth-operations.md](docs/identity-and-auth-operations.md) §15.
- [x] Org-type decision tree in ops §16.
- [x] Arrow graph configuration checklist in ops §17 (operator work remains env-side).
- Success gate: one Arrow employee can switch between Network and Consulting hats; a clinic sits under Portfolio; a Support Service partner is attached without practice memberships. *(Operator checklist — not automated in CI.)*

---

## Phase 1 — Admin UX (P0/P1) — DONE

**Outcome:** Platform admins can stand up clinics, partners, investors, and multi-hat users without tribal knowledge.

### 1A. User Memberships tab — DONE

- [x] User detail routes: `/admin/orgs/:slug/users/:userSlug` and `/users/:userSlug` with Memberships tab.
- [x] SPA hooks: [apps/web/src/hooks/useUserMemberships.ts](apps/web/src/hooks/useUserMemberships.ts) (`useUserMemberships`, create/patch/delete, `useInviteEligibleOrgs`, `useCanAddUserMembership`, `useUserMembershipsNavVisibility`).
- [x] [UserMembershipsPanel](apps/web/src/components/users/UserMembershipsPanel.tsx) + [AddUserMembershipDialog](apps/web/src/components/users/AddUserMembershipDialog.tsx); add picker uses `GET /api/users/invite-eligible-orgs` (email-domain co-tenants only); guard errors surfaced inline.
- [x] Memberships link from [UserList](apps/web/src/components/users/UserList.tsx) — shown only when another hat can be added or the user already has 2+ active memberships.
- [x] Add membership button hidden when no eligible orgs remain for the user’s email domain.

### 1B. Scenario-first org creation — DONE

- [x] [OrgCreateWizard](apps/web/src/components/admin/orgs/OrgCreateWizard.tsx) + [orgCreationScenarios.ts](apps/web/src/components/admin/orgs/orgCreationScenarios.ts).
- [x] Wired into `/admin/orgs/new` and org list create dialog.
- [x] OrgForm: `initialType` / `lockType` / follow-ups + type description; practice-group is its own scenario (not a free create-form checkbox).

### 1C. Relationship guidance — DONE

- [x] Richer labels in [relationshipActionLabels.ts](apps/web/src/components/admin/orgs/relationshipActionLabels.ts).
- [x] Franchise/Buying Group Network-wrapper tip + Create Network CTA; HIPAA BA explainer in [AddRelationshipDialog](apps/web/src/components/admin/orgs/AddRelationshipDialog.tsx).
- [x] Relationship-type counts + graph scenario filters (ownership / partners / investors) on org detail.

### 1D. Working-as + org-context clarity — DONE

- [x] Account-menu **Working as** switcher for non-platform multi-hat users ([nav-user.tsx](packages/core-ui/src/layouts/app-shell/nav-user.tsx) via [ShellSelector](apps/web/src/shells/ShellSelector.tsx)); no top banner (`OrgSwitcherBanner` removed).
- [x] Platform operators: no global act-as — impersonate (or URL `X-Org-Context` on `/admin/orgs/:slug`).
- [x] [useOrgContext](apps/web/src/hooks/useOrgContext.ts) URL-only for `/admin/orgs/:slug`.
- [x] Local-dev Vite proxy bypass so full-page redirects to `/auth/select-org` and `/auth/initiate` hit the SPA, not Express ([vite.config.ts](apps/web/vite.config.ts)).

**Phase 1 success:** design doc §12.3 criteria 1–4 without engineer help.

**Known follow-ups (not blocking Phase 1 done):** web component tests for Memberships UI; post-create onboarding checklist widgets (P2); customer-facing relationship act-as picker deferred (operators use impersonation / org URL).

---

## Phase 2 — Feature families — DONE

**Outcome:** Clinical vs business is a derived admin lens; access stays features-only.

- [x] `productFamilyForFeature()` (+ `PRODUCT_FAMILIES`, helpers) in [featureCatalog.ts](packages/types/src/featureCatalog.ts).
- [x] Feature Access UI regrouped by family in [AppFeatureAccessAccordion.tsx](apps/web/src/routes/admin/feature-access/AppFeatureAccessAccordion.tsx); registry shortcodes in help text.
- [x] [featureAccessDefaults.ts](packages/types/src/featureAccessDefaults.ts): investors business-read / no clinical; support_service business subset.
- [x] Unit tests: [productFamily.test.ts](packages/types/src/__tests__/productFamily.test.ts).

Note: DB-seeded defaults from older migrations are unchanged until an operator resets defaults in Feature Access UI (or a future migration snapshots the new rows).

---

## Phase 3 — Overlay primitive (collections) — PENDING

**Outcome:** Arbitrary cross-tree reporting sets without fake ownership Networks; all access still through one resolver.

**Prerequisite:** Prefer read-only rollup Networks for most packs (document + UX steer in Phase 1). Ship collection v1 for cuts edges cannot express.

- Types: `collection` purpose enum in `@quiver/types` (`earnout`, `integration`, `brand`, `investor_pack`, `ops_region`).
- Entities + migration: `collection` (`slug`, `name`, `purpose`, `owner_org_id`, `valid_from`/`valid_to`, `deactivated_at`) + member orgs + grantees (users and/or orgs). Soft-delete only.
- API: CRUD under platform (later network-admin for owned collections), slug public IDs.
- **Critical:** extend [CrossOrgAccessResolver.ts](apps/api/src/services/authz/CrossOrgAccessResolver.ts) to union collection grants inside the same traversal — never a parallel `∪ collection_grants` in controllers. Paths that include a collection hop force `canAccessPhi = false` and read-only (same family as Stakeholder in [crossOrgPolicy.ts](apps/api/src/services/authz/crossOrgPolicy.ts)).
- Admin UI: CRUD with purpose tags, member/grantee pickers, validity; **steer to edges first** before create; explicit read-only / non-PHI copy.
- Integration tests: collection grant without Portfolio; PHI stays false; soft-deleted / expired collections ignored by resolver.

---

## Phase 4 — Relationship hardening — PENDING

**Outcome:** Partner carve-outs and recoverable deletes without shadow Networks.

**Already partial:** portfolio soft-delete + resolver `deactivatedAt IS NULL` filter + list `includeDeactivated` API.

- Soft-delete **all** relationship contexts on `DELETE` in [orgRelationshipController.ts](apps/api/src/controllers/orgRelationshipController.ts) (today only portfolio soft-deletes; others `repo.remove`).
- SPA: optional `includeDeactivated` toggle in [useOrgRelationships.ts](apps/web/src/hooks/useOrgRelationships.ts) / RelationshipsPanel (API already supports it).
- Add typed `support_service_subtype` enum in `@quiver/types` + column/schema/UI on Support Service edges (`hr`, `insurance`, `facilities`, `rcm`, `it`, …) — **not** free-form `metadata`.
- Add `exclude_org_ids` (or include-only via collection) for network-targeted Support / Franchise / Buying Group edges; document in ops.
- Keep `metadata` for non-authz annotations only.
- Update identity architecture/ops delete tables (already partially corrected on this branch).

---

## Phase 5 — Deal CRM MVP — PENDING

**Outcome:** M&A lifecycle hanging off the org graph (not patient `crmSegment`).

- Greenfield entities (org-scoped, slug IDs): deal/stage enum (`Prospect → LOI → Diligence → Closed → Integrating → Stabilized`), practice links, earnout plans, integration checklist items. Do **not** overload [crmSegments.ts](packages/types/src/crmSegments.ts).
- Authz: structural access + optional read-only Network/collection for rollups; Integrator persona features under business family.
- No PHI in CRM — link to CDR patients if needed.
- UI: replace/augment local-only valuation surfaces under acquisitions features with persisted deal records where appropriate; guest Apex remains pre-org intake.

---

## Phase 6 — IWMS build-out — PENDING

**Outcome:** Location-scoped facilities/assets behind existing feature keys.

- Persist behind `operational.facilities.manage` / `operational.equipment.manage` (today placeholder views).
- Entities keyed to `location_id` / practice org; partner access via Support Service (subtype `facilities`, typically non-BA).
- Replace [FacilitiesManagementView](apps/web/src) / Equipment placeholders with real CRUD.
- Can run in parallel with Phase 5 once Phase 1 (and preferably Phase 4 subtype) is solid.

---

## Cross-cutting constraints (every phase)

- HIPAA: us-east-2 / us-west-2; IAM roles only; Investor/collection paths never silently gain PHI.
- Tests: synthetic fixtures only; never `_sandbox/` or production Hub captures.
- One access choke point: memberships, relationships, and collections all resolve through `CrossOrgAccessResolver`.
- Anti-patterns from design §14: no new org types per reporting axis; no practice memberships for partners/investors; no earnout math in `org_relationship.metadata`.

---

## Suggested shipping order (PRs)

1. ~~**Phase 1A** Memberships tab~~ (done with 1B–2 in this branch)
2. ~~**Phase 1B–1D** Scenario wizard + relationship copy + Working-as / context clarity~~
3. ~~**Phase 2** Feature families~~
4. **Phase 4** Soft-delete-all + support subtype (before collections/CRM rely on recoverable edges)
5. **Phase 3** Collections + resolver integration
6. **Phase 5 / 6** Deal CRM and IWMS (parallel tracks)

Phase 0 docs are in ops; live Arrow graph config remains operator checklist §17.

**Keep this file and [org_evolution_roadmap_2435628f.plan.md](org_evolution_roadmap_2435628f.plan.md) in sync** (same status / checklists).
