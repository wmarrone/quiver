---
name: Portfolio work surface
overview: "Fix the Network-hat vs practice-data mismatch for IWMS and clinical: Network users stay in their Network membership, but practice-owned IWMS creates always name a child practice (and OU), and clinical screens require a practice context via X-Org-Context. VCP and a cross-practice clinical union are explicit follow-ups."
todos:
  - id: iwms-picker-prefill
    content: OwnerPracticePicker always visible for portfolio; lock-show single practice name; stop locations.tsx Network slug prefill; LocationForm order Practice → OU → Name
    status: completed
  - id: iwms-other-creates
    content: Same hide/prefill rules for location tags, operating units (keep practice-group self), location paste import
    status: completed
  - id: clinical-practice-gate
    content: "First customer X-Org-Context: CDR/Bullseye only. sessionStorage keyed by user+hat and cleared on logout/hat-switch; re-check slug vs reachable practices; clinical gate calls resetAllQueries itself (existing path does not); every portfolio clinical hook needs enabled+practice in queryKey"
    status: completed
  - id: docs-updocs
    content: Update IWMS scoping, identity §6.3 and §12, features/shells, CDR §9, org-multi-capacity; pnpm updocs; keep todo.md follow-up pins current
    status: completed
  - id: denial-tests
    content: New web tests for Network location owner + clinical gate; extend existing cross-org / canAccessPhi denials if a gap remains (do not rewrite)
    status: completed
isProject: false
---

# Portfolio work surface (IWMS + clinical)

## Problem (read this first)

A **Network** org is governance and rollup. A **practice** org is the PHI / EHR / location boundary ([docs/org-multi-capacity-and-lifecycle.md](docs/org-multi-capacity-and-lifecycle.md) §2). Portfolio and holding edges say who may act in whose tenancy. They do **not** make the Network a clinic.

Network users (and Support Service users covering a client Network) almost always work on **child-practice data**: locations, equipment at sites, charts, invoices. The session hat is correctly the Network (`session.activeOrgId`). The defect is that **writes and clinical reads default to that hat** (`effectiveOrgId` = Network) unless something extra is passed.

What a Network user experiences today:

- **Add location** looks like creating a site on the Network. [`OwnerPracticePicker`](apps/web/src/components/operational/OwnerPracticePicker.tsx) **returns `null`** when `practices.length <= 1` and Network-wide is not allowed. The dialog in the screenshot starts at Name / Address. OU exists much later and stays disabled until a practice slug is set.
- **Wrong silent prefill.** [`apps/web/src/routes/operational/locations.tsx`](apps/web/src/routes/operational/locations.tsx) does `operationalScopeOrgCount === 1 → initialOwnerPracticeSlug = principal.orgSlug`. For a Network with one portfolio practice, count is 1 but `orgSlug` is the **Network**. Submit 400s (`Locations must be owned by a practice`) or sends an illegal owner.
- **API is already practice-only for locations** ([`locationController.ts`](apps/api/src/controllers/locationController.ts) rejects `!target.isPractice`). The safety net is not a product flow.
- **Clinical is empty.** Networks may hold `cdr.clinical-review.read` / `bullseye.viewer`. CDR/Bullseye query `WHERE org_id = effectiveOrgId`. Patients live on practices. Customer SPA [`useOrgContext`](apps/web/src/hooks/useOrgContext.ts) sends `X-Org-Context` **only** on `/admin/orgs/:slug/...`. A Network user gets Clinical nav and empty lists. Empty copy tells them to run EHR sync — wrong.
- **IWMS lists already do the right thing** (`resolveOpsScope` → `org_id IN` portfolio). Creates use a bolt-on `ownerPracticeSlug` without switching the hat. Contacts/vendors correctly write to the Network (shared master data). That exception stays.

Hat (membership) and work surface (whose rows) were collapsed. This plan separates them for **IWMS** and **clinical** only.

```mermaid
flowchart LR
  hat["Hat: Network membership"]
  iwmsLists["IWMS lists: resolveOpsScope from hat"]
  iwmsWrite["IWMS practice-only write: ownerPracticeSlug"]
  clinical["Clinical: X-Org-Context to one practice"]
  hat --> iwmsLists
  hat --> iwmsWrite
  hat --> clinical
  iwmsWrite --> practiceRow["Row.org_id = practice"]
  clinical --> practiceCdr["CDR/Bullseye effectiveOrgId = practice"]
```

### Why clinical is one practice in this effort (not a PHI union)

PHI **storage** stays on the practice (1:1 EHR instance, CE boundary). A Network user with Portfolio access **may** see PHI at those practices (`canAccessPhi` is true on a non-stakeholder path). That is not the same as “the Network org has patients.”

A **portfolio union list** (all patients across PHI-reachable practices, row tagged with practice) is a real product ask and is **out of scope**. It needs new list queries, per-row authz, and audit `effective_org` per row. Do not mash two EHR identities into one chart. **This plan ships pick-a-practice clinical** so Network users can use CDR/Bullseye at all. Union is a follow-up (same bucket as VCP).

Do **not** set `X-Org-Context` globally for a Network user. [`resolveOpsScope`](apps/api/src/services/operational/resolveOpsScope.ts) walks from `effectiveOrgId`. A global switch to Clinic A would collapse IWMS portfolio lists to one practice. Clinical sends the header; IWMS create does not.

### Out of scope

- **VCP / Archimedes / financial rollups** — second effort (different aggregation rules).
- **Portfolio clinical union** — follow-up, as decided.
- **Users / staff / memberships** — same-shaped hole, **next** after this plan, not in this ship. `POST /api/users` still inserts into `effectiveOrgId` (the Network hat). A Network HR user inviting clinic staff creates a Network member, not practice staff. Corporate staff on the Network remains valid. Pin lives in [todo.md](../../todo.md) and must be honored by [staff_and_employment_module_a2d533fd.plan.md](staff_and_employment_module_a2d533fd.plan.md) — do not treat this IWMS/clinical change as having fixed invites.
- **Contacts / vendors** — keep writing to the Network hat (economies of scale). No practice owner picker.
- **Guest / Apex / Care** — separate cookie and router.
- **New org types, collections, or a second hat.**

---

## Hard lines (do not violate)

- `X-Org-Context` is a **request to switch**. Server binds `effectiveOrgId` only after `CrossOrgAccessResolver`. Controllers do not read the header to pick a row ([AGENTS.md](AGENTS.md), identity §6.4).
- Capability stays on the **hat** (`principal.orgId` grants). Tenancy, row scope, and PHI stay on the target.
- Practice-only IWMS types never fall back to `scope.self` when self is a Network. Fail closed.
- Clinical practice change **must call `resetAllQueries` itself.** The existing wipe runs on hat switch, logout, 401, and impersonation only. Operator `/admin/orgs/A` → `/admin/orgs/B` does **not** reset (it relies on `xOrgContext` in the query key). Do not assume “the existing reset path” fires on a customer practice change.
- This is the **first customer use of `X-Org-Context`**. Send it only from CDR / Clinical Review and Bullseye Viewer customer routes. Not IWMS, not Users, not VCP, not a global header. Operator `/admin/orgs/:slug` stays as it is.
- Do not initiate impersonation. Do not put PHI in audit `details`.

---

## 1. IWMS: practice-owned creates always name a practice

### Owner control

Change [`OwnerPracticePicker`](apps/web/src/components/operational/OwnerPracticePicker.tsx):

- **Never hide** for a Network / Support Service / multi-practice session.
- **Zero practices:** do not render a fake form. Empty state: no practice to attach this record to.
- **One practice:** show a **locked** field with that practice’s **name** (and send that practice’s slug). Never hide.
- **Many practices:** required select, empty until chosen.
- Auto-select the single ops-scope **practice** slug. Never `principal.orgSlug` unless that slug **is** the practice.

Callers with `allowNetworkWide` (contracts, licenses, equipment) keep “Network-wide.” With one practice they still see Practice | Network-wide (picker already stays up when `canOwnNetworkScope`). Do not hide that either.

### Prefill bug

In [`apps/web/src/routes/operational/locations.tsx`](apps/web/src/routes/operational/locations.tsx), stop `initialOwnerPracticeSlug={singlePractice ? principal.orgSlug : undefined}`.

- Practice hat: omit or pass self (picker can lock-show the name).
- Network + one child: pass that child’s slug from `/api/ops-scope/practices`, or let the picker lock-set it.
- Practice-detail and list `context.practiceSlug` ([`/operational/practices/:slug`](apps/web/src/routes/operational/practices/[slug].tsx)) stay as they are (already the child).

### Location dialog flow

[`LocationForm`](apps/web/src/components/locations/LocationForm.tsx) create (especially `variant="facilities"`):

1. Practice (always visible per rules above)
2. Operating unit (leaf units of **that** practice only; enabled after practice; Unassigned allowed)
3. Name, address, rest

Do **not** add a session-aware refine to the shared API Zod create schema (practice-hat creates still omit `ownerPracticeSlug` and the API binds `scope.self`). Enforce in the **form**: lock-set / require a practice slug before submit when the hat is not itself that practice. The API 400 stays the backstop.

Same hide/prefill class for **practice-only** creates: location tags, operating units (except practice-group self / group units — omit `ownerPracticeSlug` when owner is “This practice group”), location paste import ([`PasteImportPage`](apps/web/src/components/import/PasteImportPage.tsx) currently skips owner when `practices.length <= 1`).

Contracts / licenses / equipment: no field-order overhaul; they already lead with Owner and allow Network-wide. Only stop hiding and never default owner to the Network unless the user chose Network-wide.

---

## 2. Clinical: required practice context (pick now, union later)

Reuse the existing API. Do **not** expand CDR list/detail to `resolveOpsScope` `IN (...)`. Do not store patients on the Network. `ownerPracticeSlug` reachability, `canAccessPhi` after the header, Guest/Apex/Care isolation, and contacts/vendors staying on the Network hat are already correct — do not reopen them.

### Customer practice gate

On portfolio-shell clinical routes only (`/clinical-review/*`, `/bullseye` — not simulator-as-platform, not `/admin/orgs/:slug`):

- One shared **clinical practice context** (small hook/provider), not a picker copy-pasted on every page. Sidebar links to `/clinical-review` and `/bullseye` do **not** carry query strings today — URL-only state is dropped on nav. Persist last practice in `sessionStorage` **and** sync `?practice=<slug>` on the clinical routes so refresh works and Clinical ↔ Bullseye keep the same practice.
- Required **Practice** control on that shared clinical layout. One practice → locked name, still visible. Zero → empty state, no PHI UI.
- **Practice-group Networks** (`is_practice_group`) still pick a **member practice**. The group Network is a CE for governance; CDR rows stay on each EHR practice. Do not send `X-Org-Context` as the group Network.
- Extend [`useOrgContext`](apps/web/src/hooks/useOrgContext.ts) so those customer clinical routes return that slug as `xOrgContext`. **Do not** send it from IWMS or any other customer surface. This is the first non-operator sender of the header; keep the blast radius to CDR + Bullseye.
- Empty states: “Select a practice to review clinical data,” not “run EHR sync.”

Operator `/admin/orgs/:slug/clinical-review` and `/admin/orgs/:slug/bullseye` stay URL-driven. No change to the header contract.

### Agents will miss these three (do not skip)

**1. `sessionStorage` is new and is not wiped by today’s session teardown.** Logout and hat-switch already wipe React Query; they do **not** clear `sessionStorage`. Key the last-practice value by **user + hat** (not a single global key). Clear that key on logout **and** on hat switch. Before enabling any PHI query, re-check the stored (or `?practice=`) slug against the **current** reachable ops-scope practices. A leftover `?practice=` from a user who lost the edge, or a slug from another hat, must drop to empty — not keep firing `X-Org-Context` at a practice they can no longer reach.

**2. `resetAllQueries` will not run on a practice change unless the clinical gate calls it.** Today it runs on hat switch, logout, 401, and impersonation only. Operator `/admin/orgs/A` → `/admin/orgs/B` does **not** reset; those screens rely on `xOrgContext` in the query key. The customer clinical gate must invoke the wipe itself on every selected-practice change. Do not write “use the existing reset path” and walk away. A key-only strategy without the wipe is how Clinic A patients stay on screen after switching to Clinic B.

**3. `useCdrPatients` and the Bullseye load have no `enabled` gate today.** Safety is route + API (`org_id = effectiveOrgId`). Every portfolio clinical hook (patients, invoices, payments, Bullseye patient load — the full set, not one file) needs `enabled: false` until a **reachable** practice is selected, and the query key **must include that practice**. Skip `enabled` → Network-hat empty calls (and the “run EHR sync” empty state). Skip the key → stale PHI after a switch even if you reset late. Practice-hat sessions stay `enabled: true` with no header, as today.

### What the backend already does

Setting `X-Org-Context: <practice-slug>` makes `effectiveOrgId` the practice. CDR/Bullseye filters already use that. `CrossOrgAccessResolver` + `requirePhiAccess()` stay the gate. Support Service still needs BA + clinical grants on the **hat** (existing feature rules).

Denial cases: practice not reachable → 403 `/problems/cross-org-denied`; `canAccessPhi === false` → 403 `/problems/phi-restricted-context` and no PHI in the body.

---

## 3. Docs

Update the live contract pages (then `pnpm updocs` for operator-docs copies):

- [docs/iwms-operations-and-portfolio-scoping.md](docs/iwms-operations-and-portfolio-scoping.md) §4 — Owner is never hidden; one-practice shows the name; locations route does not prefill the Network slug; create field order Practice → OU → identity.
- [docs/identity-and-auth-architecture.md](docs/identity-and-auth-architecture.md) §6.3 — locations list is `resolveOpsScope`, not `effectiveOrgId` only; customer clinical may send `X-Org-Context` from the clinical practice gate (not only operator `/admin/orgs/:slug`).
- Same file **§12** — the known limitation “cross-org context is URL-driven in the operator SPA only” is no longer true; replace with operator URL + customer clinical practice gate. IWMS still does not send the header.
- [docs/features-roles-and-shells.md](docs/features-roles-and-shells.md) §7 — Network Clinical is empty until a practice is selected; grants stay on the Network.
- [docs/clinical-data-repository-architecture.md](docs/clinical-data-repository-architecture.md) §9 — Network readers drill in via practice context; writes remain practice-only; portfolio union is not shipped.
- [docs/org-multi-capacity-and-lifecycle.md](docs/org-multi-capacity-and-lifecycle.md) — one sentence that regular Networks get Clinical nav but not Network-owned CDR rows.

Do not implement from operations or the findings log.

### Follow-up pins (write into [todo.md](../../todo.md), do not lose)

These are **not** this ship. They are the same problem in other feature families. Keep them on the master list so the next agent does not rediscover them from a chat:

1. **Users / Staff (next same-shaped hole).** Network hat + `effectiveOrgId` invite/create puts clinic people on the Network org. Corporate Network employment is the exception; clinic roster is not. Point at this plan for the hat-vs-work-surface diagnosis and at the staff umbrella plan for the employment model.
2. **Portfolio clinical union.** Pick-a-practice is shipped here; a cross-practice patient/invoice list is not.
3. **VCP / Archimedes.** Second effort; aggregation rules differ from IWMS and from clinical.
4. **`X-Org-Context` is not a global customer act-as.** After this plan, the identity todo “SPA UI for X-Org-Context org switching” must not be read as “put the header on every request.” Clinical only, plus existing operator `/admin/orgs/:slug`.

---

## 4. Tests (requirement, not implementation)

Would fail without this change:

- **IWMS web:** Network session + 1 portfolio practice → Add location shows that practice’s name, POST body has the **practice** slug, not the Network slug.
- **IWMS web:** Network + N practices → submit without a practice does not succeed; picker visible.
- **IWMS API (existing + gap):** location create as Network without `ownerPracticeSlug` still 400; with a reachable practice 201 and `org_id` = practice.
- **Clinical web:** Network + clinical grants, no practice selected → CDR/Bullseye list queries do not fire (`enabled: false`; no Network-org request).
- **Clinical:** selecting a practice sends `X-Org-Context` on CDR/Bullseye and session; query keys include that practice; navigating Clinical → Bullseye keeps that practice; changing practice **calls `resetAllQueries` in the gate** (do not rely on hat-switch/logout).
- **Clinical:** leftover `?practice=` / `sessionStorage` slug not in the current reachable set → treat as empty; no PHI query. Logout and hat-switch clear the user+hat storage key.
- **Denial:** reuse existing cross-org / `canAccessPhi=false` API tests if they already pin the contract. Add only if a gap remains. New coverage is the customer gate, not a second resolver suite.

No `_sandbox/` fixtures. Cite R10 in [docs/dev/engineering-standards.md](docs/dev/engineering-standards.md).

---

## Suggested implementation order

Do not reorder. Screenshot first, then the rest of practice-only IWMS creates, then clinical, then docs/tests.

1. Picker + locations prefill + LocationForm field order (fixes the screenshot).
2. Tags, operating units, location import.
3. Clinical practice gate + `useOrgContext` on CDR/Bullseye only + `enabled` + practice in query keys + **gate-called** `resetAllQueries` + user+hat `sessionStorage` with logout/hat-switch clear and reachability re-check.
4. Docs / `pnpm updocs` + [todo.md](../../todo.md) follow-up pins + tests above.

Browser-check: Network hat, one-practice and multi-practice Add location; create from `/operational/practices/:slug`; Clinical Review before/after practice select; confirm IWMS location **list** still shows the whole portfolio (no global header).
