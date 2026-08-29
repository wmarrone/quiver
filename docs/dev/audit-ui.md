# Quiver Application UI / UX Audit

**Original audit:** 2026-08-05  
**Re-verified:** 2026-08-20 (every finding re-checked against the live tree; contrast recomputed from current tokens)  
**Scope:** `apps/web`, `packages/core-ui`  
**Out of scope:** `apps/apex`, `apps/care` (guest delivery SPAs), `apps/api`, `infra/`  
**Related:** [apps/ztheme](../../apps/ztheme) is not audited as a product surface; its showcase coverage gap against core-ui primitives was closed and the finding removed.  
**Depth:** Accessibility (WCAG 2.2 AA expectations), visual and interaction consistency, and responsive / edge-case behavior traced end-to-end through auth → shell → clinical review → admin forms.  
**Method:** Static code-path verification against the live tree. Contrast ratios are computed from the OKLCH token values in `packages/core-ui/src/styles/globals.css`, cross-checked against the hex annotations in that file. No runtime axe / Playwright / screen-reader run was performed, so screen-reader behavior is inferred from DOM semantics.

**Convention — this is a live open-findings document.** Findings confirmed remediated are **deleted**, not struck through. The full historical record, including the original text of every removed finding and the remediation corrections attached to it, lives in git history (`git log --follow docs/dev/audit-ui.md`). A finding that reappears is filed under a **new** ID rather than resurrected, so IDs are never reused. Partially remediated findings stay, rewritten to describe only the residual gap, with severity adjusted to the residual risk.

**Related:** [craftsmanship-audit.md](craftsmanship-audit.md) · [audit.md](audit.md) · [access-control-audit.md](access-control-audit.md) · [engineering-standards.md](engineering-standards.md)

---

## Executive summary

The 2026-08-05 audit raised 32 findings, of which 30 were subsequently marked remediated. The 2026-08-20 re-verification confirmed **21 of those fixes are complete** and deleted them. **Nine were marked remediated but are only partially so**, and they remain below with corrected scope and severity.

All five original high-severity findings are genuinely closed. The focus indicator is now night-700 at full opacity on an `outline` (11.48:1 on light backgrounds, up from ~1.27:1), `--muted-foreground` clears AA in both themes (5.25:1 light, 6.35:1 dark), the clinical CDR lists use the shared DataTable pager against a server-side `page` / `pageSize` / `total` contract, and wayfinding is complete — skip link, runtime document title, real breadcrumb, route focus and scroll reset, and `aria-current` on sidebar links.

The residual pattern is consistent and worth stating plainly: **the primitives were fixed and the adoption was not finished.** `Field` now wires `aria-invalid` and `aria-describedby` correctly through `useFieldControl`, but 53 raw `<p className="text-destructive">` error renderings remain and the `FieldInput` wrapper reaches only 19 files (UI-003). `Table` accepts an `accessibleName` that becomes an sr-only caption, and 15 of the roughly 30 data tables pass it (UI-016). A shared `QueryError` with Retry exists and 43 components still hand-roll their error branch (UI-023). Client-side pagination shipped for three admin lists and five operational lists remain unbounded (UI-019). The remaining token gap is narrower but real: `--accent-foreground` on the accent tint sits at 3.53:1, and `--warning-foreground` fails on the solid `--warning` fill while passing on the tint (UI-007).

| Severity      | Count |
| ------------- | ----- |
| Critical      | 0     |
| High          | 0     |
| Medium        | 4     |
| Low           | 5     |
| Informational | 2     |

---

## Architecture (UI request path)

```mermaid
flowchart TD
  Login["AuthInitiatePage OTP"] --> SelectOrg[SelectOrgPage]
  SelectOrg --> Shell[ShellSelector]
  Shell --> AppShell["AppShell: skip link + SiteHeader + Sidebar nav"]
  AppShell --> Main["SidebarInset main#main-content"]
  Main --> Focus[RouteFocusReset]
  Focus --> Gates["ProtectedRoute / RequireFeature / RequirePhiAccess / AdminGate"]
  Gates --> Page["Route view"]
  Page --> Forms["RHF + Field / useFieldControl"]
  Page --> Tables["Table accessibleName / DataTable pager"]
  Page --> Charts["Audiogram / Bullseye / ASI with sr-only data tables"]
  Forms --> Toast[Sonner]
  Forms --> Inline[FieldError role=alert]
```

Five flows were traced end-to-end in both passes: OTP login through org selection into the shell; sidebar navigation and org switching; clinical review list → patient detail → charts; an admin create/edit mutation from open through validation failure to toast; and destructive delete confirmation patterns.

---

## Findings

Findings are ordered by severity, then by category. IDs are `UI-0NN` so they never collide with `AUDIT-0NN` in [audit.md](audit.md).

---

### UI-003 — Form-error accessibility is wired in the primitives but not adopted at most call sites

- **Severity:** Medium (was High; the association mechanism now exists and works)
- **Category:** Accessibility
- **Location:**
  - Working mechanism: [`packages/core-ui/src/components/ui/field.tsx`](../../packages/core-ui/src/components/ui/field.tsx) — `useFieldControl()` returns `aria-invalid` / `aria-describedby` (39–60), `FieldError` sets `id={errorId}` + `role="alert"` (314–317), `FieldDescription` sets `id={descriptionId}` (222–224)
  - Working mechanism: [`apps/web/src/components/forms/fieldControls.tsx`](../../apps/web/src/components/forms/fieldControls.tsx) lines 11–13 spread control props onto the input — note this wrapper lives in `apps/web`, not in the design system, so `apps/care` and `apps/apex` cannot reuse it; [`apps/web/src/lib/formErrors.ts`](../../apps/web/src/lib/formErrors.ts) lines 75–84 call `setFocus` on the first invalid field
  - Incomplete adoption: `FieldInput` / `FieldSelectTrigger` used in 19 files; 53 remaining raw `<p className="text-destructive">` error renderings; direct `aria-invalid` / `aria-describedby` occurrences in `apps/web/src` still only 3 / 2, nearly all in tests and lib code
- **Issue:** The original finding was that error text was not programmatically associated with its control anywhere in `apps/web`. That is now solved _in the design system_: any field built with `Field` + `FieldInput` + `FieldError` gets correct `aria-invalid` and `aria-describedby` wiring for free, and `createNotifyFormErrors` moves focus to the first invalid control. The gap is adoption — most forms still render errors as a bare styled paragraph outside the `Field` pattern, so those fields have no association and no `role="alert"`.
- **Impact:** Screen-reader users get correct behaviour on the forms that were migrated and the original behaviour on the ones that were not. Because both patterns are live, the accessible experience of a form is now unpredictable from the outside, which is harder to reason about than a uniform failure.
- **Evidence:** `useFieldControl` and `FieldError` implementations read directly; grep counts for `FieldInput` adoption versus raw `text-destructive` paragraph errors.
- **Reproduction:** Submit an empty required field in a migrated form (Add User) and in a non-migrated one (an operational modal form) and compare the DOM — the first has `aria-invalid` and a described-by error, the second has neither.
- **Recommended fix:** Migrate the remaining call sites to `Field` + `FieldInput` / `FieldSelectTrigger` + `FieldError`, and add a lint rule that flags `text-destructive` on a `<p>` inside a form so new code cannot reintroduce the pattern. The 53 occurrences are the work item; the mechanism needs no further change.
- **Confidence:** Confirmed

---

### UI-007 — Two token pairings still fail contrast: accent text on tint, and warning text on the solid fill

- **Severity:** Medium
- **Category:** Accessibility
- **Location:** [`packages/core-ui/src/styles/globals.css`](../../packages/core-ui/src/styles/globals.css)
  - `--accent-foreground` `#a87800` on `--accent` `#fff3c4` (lines 208–209) — **3.53:1**, needs 4.5:1 as text
  - `--warning-foreground` `#92400e` on solid `--warning` `#d97706` (lines 214, 217) — **2.23:1**; white on the same fill is **3.19:1**
  - Fixed and verified: `--input` is now night-400 `#7b8394` at 3.81:1 on card; dark `--destructive` `#e69c8f` at 5.48:1 and dark `--success` `#9fdece` at 7.96:1 both clear AA as text
  - Intentionally unchanged: `--border` `#e8e4dc` at 1.20:1, documented as decorative separation rather than a control boundary
- **Issue:** The original finding covered four token problems. Two are fixed. Two remain. The accent gold-on-tint pairing is the default hover and highlight treatment and fails body-text contrast. The warning pairing is safe on `--warning-tint` (roughly 6.37:1) but fails badly on the solid `--warning` fill, and **no text colour rescues the solid fill** — white reaches only 3.19:1 and the Nightfall alternative about 3.80:1.
- **Impact:** Accent-highlighted text is below AA wherever the accent tint is used as a text background, which includes hover states in menus and lists. The warning case is a latent trap rather than a live failure: warning UI currently routes through the tint, so any future component that puts text on the solid amber inherits a guaranteed AA failure.
- **Evidence:** Token values read from the current stylesheet and converted OKLCH → sRGB; ratios in the refreshed appendix matrix below.
- **Reproduction:** Contrast-check `#a87800` on `#fff3c4`, then `#92400e` on `#d97706`.
- **Recommended fix:** Darken `--accent-foreground` until it clears 4.5:1 on the accent tint. For warning, treat solid `--warning` as a non-text fill by rule — it is only valid for icons, bars, and borders at 3:1 — and keep all warning text on `--warning-tint` with `--warning-foreground`. Encoding that as a charter rule is more durable than fixing the token, because the token cannot be fixed.
- **Confidence:** Confirmed

---

### UI-016 — `Table` supports an accessible name; roughly half of the data tables pass one

- **Severity:** Medium
- **Category:** Accessibility
- **Location:**
  - Working mechanism: [`packages/core-ui/src/components/ui/table.tsx`](../../packages/core-ui/src/components/ui/table.tsx) — `accessibleName` renders an sr-only caption (61–62, 91–124), the overflow wrapper is a focusable region with `tabIndex={0}` (131–133), and header cells default to `scope="col"` (202–208)
  - Incomplete adoption: `accessibleName=` passed 15 times across roughly 30 data tables. Unnamed examples: [`FeeMappingAdmin.tsx`](../../apps/web/src/components/fee-mappings/FeeMappingAdmin.tsx) line 241, [`ReviewGrid.tsx`](../../apps/web/src/components/import/ReviewGrid.tsx) line 266, [`BullseyeMeasurementsTable.tsx`](../../apps/web/src/components/bullseye/BullseyeMeasurementsTable.tsx) line 200
- **Issue:** The original finding was that no table had an accessible name, the scroll container was not keyboard-operable, and header cells lacked `scope`. All three are now solved in the primitive, and the keyboard-scrollable region and `scope="col"` apply automatically to every consumer. The accessible name does not, because it requires each call site to pass a prop.
- **Impact:** Screen readers announce roughly half the product's data tables as an unnamed "table". `BullseyeMeasurementsTable` is a notable miss because it is the paired data alternative for a clinical chart, so it is precisely the table a non-visual user is sent to.
- **Evidence:** Primitive source read directly; grep count of `accessibleName=` against the set of `<Table` consumers.
- **Reproduction:** Open the VoiceOver table rotor on Fee Mapping — the table has no name.
- **Recommended fix:** Pass `accessibleName` on every remaining `<Table>`, prioritising the clinical ones. Consider making the prop required in the component's TypeScript signature so the compiler enforces it — this is a case where a breaking type change is cheaper than a checklist.
- **Confidence:** Confirmed

---

### UI-019 — Client-side pagination reached three admin lists; five operational lists are still unbounded

- **Severity:** Medium
- **Category:** Performance
- **Location:**
  - Paginated at page size 25 via `useClientPagination` + `ClientPagination`: [`OrgList.tsx`](../../apps/web/src/components/admin/orgs/OrgList.tsx) line 69, [`UserList.tsx`](../../apps/web/src/components/users/UserList.tsx) line 256, [`LocationList.tsx`](../../apps/web/src/components/locations/LocationList.tsx) line 139
  - Still rendering every row: `VendorList`, `ContactList`, `OpsLicenseList`, `VendorContractList`, `EquipmentManagementView`
- **Issue:** The counterpart to the (now closed) clinical truncation finding. Admin and operational lists fetch complete arrays and render them with `.map` into a full table. Three lists were migrated to client-side pagination; the operational family was not.
- **Impact:** On large tenants the unpaginated lists produce hundreds of DOM rows, slow interaction, and a very long keyboard tab sequence. Equipment and contracts are the most likely to grow without bound, since they scale with facilities rather than staff.
- **Evidence:** `ClientPagination` import list compared against the set of list components; the five named components have no pagination or virtualization.
- **Reproduction:** Load Equipment or Vendor Contracts in an environment with a large dataset and observe the full table render.
- **Recommended fix:** Apply the existing `useClientPagination` + `ClientPagination` pair to the five remaining lists — the pattern is already proven in this codebase and needs no API change. Server-side pagination for these endpoints remains separate, larger work.
- **Confidence:** Confirmed

---

### UI-012 — A minority of dialog form controls sit outside the `Field` labeling pattern

- **Severity:** Low (was Medium; the high-traffic forms named in the original finding are fixed)
- **Category:** Accessibility
- **Location:**
  - Fixed: [`LocationForm.tsx`](../../apps/web/src/components/locations/LocationForm.tsx) lines 543–634 — address and phone fields now use `FieldLabel` + `FieldInput` / `FieldSelectTrigger` with `autoComplete`; [`WorkflowSubjectPatientField.tsx`](../../apps/web/src/components/workflows/WorkflowSubjectPatientField.tsx) lines 53–60 — labeled inputs with `htmlFor`
  - Remaining: [`ReportingHoursAdmin.tsx`](../../apps/web/src/components/reporting/ReportingHoursAdmin.tsx) lines 181–207 — manual `Label htmlFor` + `SelectTrigger id`, plus similar hand-wired selects in other admin dialogs
- **Issue:** The placeholder-only inputs from the original finding are gone. What remains is hand-wired labeling: `Label htmlFor` paired with an explicit `SelectTrigger id`. This produces a correct accessible name, so it is not a defect in itself, but it bypasses `useFieldControl` and therefore gets no `aria-invalid` or `aria-describedby` wiring when validation fails.
- **Impact:** These controls are named but not error-associated, which makes them a subset of UI-003 rather than an independent labeling failure. Downgraded accordingly.
- **Evidence:** Cited files read directly; labels resolve correctly but no `Field` context is present.
- **Reproduction:** Inspect the Add provider assignment dialog — selects have names but no `aria-describedby` when invalid.
- **Recommended fix:** Fold into the UI-003 migration rather than tracking separately: converting these to `Field` + `FieldSelectTrigger` fixes labeling and error association in one edit.
- **Confidence:** Confirmed

---

### UI-013 — `autoComplete` coverage tripled; requiredness is still not announced

- **Severity:** Low
- **Category:** Accessibility
- **Location:** `autoComplete` now set in 18 files under `apps/web` (was 6) · `aria-required`: **0** occurrences in `apps/web` or `packages/core-ui` · required indication: only ad-hoc text such as `(required)` in [`workflows/[slug].tsx`](../../apps/web/src/routes/workflows/[slug].tsx) line 306
- **Issue:** The autocomplete half of the original finding is substantially fixed. The requiredness half is untouched: no field advertises `aria-required`, `FieldLabel` has no required-marker convention, and required fields are still discovered only by failing validation.
- **Impact:** Users cannot tell which fields are mandatory before submitting, and assistive technology is never told. On long operational forms this turns a submit into a guessing game. WCAG 3.3.2 expectations are unmet for staff forms.
- **Evidence:** Grep counts for `autoComplete`, `aria-required`, and `required` across `apps/web`.
- **Reproduction:** Open any operational create form and inspect a mandatory input — no `required`, no `aria-required`, no visual marker.
- **Recommended fix:** Add a `required` prop to `FieldLabel` that renders a visible marker and sets `aria-required` on the associated control through `useFieldControl`. Doing it in the primitive means the remaining work is mechanical and cannot drift.
- **Confidence:** Confirmed

---

### UI-014 — Dialog descriptions are effectively complete; toasts remain the primary error channel

- **Severity:** Low (was Medium)
- **Category:** Accessibility
- **Location:** 207 `DialogContent` against 198 `DialogDescription` in production code, with the only genuine omission in a test file · [`ReportingHoursAdmin.tsx`](../../apps/web/src/components/reporting/ReportingHoursAdmin.tsx) lines 174–176 now has one · [`apps/web/src/lib/formErrors.ts`](../../apps/web/src/lib/formErrors.ts) lines 61–68 still routes validation failure to a Sonner toast
- **Issue:** The `DialogDescription` gap from the original finding is closed. The second half — important errors delivered only through an auto-dismissing toast — persists, though it is now much less severe because `FieldError` gives migrated forms a durable inline error and `setFocus` moves the user to the offending field.
- **Impact:** On forms that have not adopted `Field` (see UI-003), a toast is still the only error signal and it disappears after roughly four seconds. On migrated forms the toast is a redundant summary, which is fine.
- **Evidence:** Usage counts for both dialog primitives; `notifyFormErrors` implementation.
- **Reproduction:** Submit an invalid non-migrated form and wait — the only error indication disappears.
- **Recommended fix:** Resolves itself as UI-003 adoption completes. Independently, give `toast.error` a longer duration or make it sticky, since error toasts and success toasts should not share a dismissal policy.
- **Confidence:** Confirmed

---

### UI-023 — Shared `QueryError` exists; most error branches still hand-roll their own

- **Severity:** Low
- **Category:** Visual Consistency
- **Location:** [`apps/web/src/components/common/QueryError.tsx`](../../apps/web/src/components/common/QueryError.tsx) lines 10–22 provides a Retry that calls `refetch()` · adopted in 15 components · 43 components still handle `isError` inline without it
- **Issue:** The original finding asked for a shared error component with Retry, and for empty states to distinguish "no data" from "no filter matches". `QueryError` was built and adopted in the clinical lists and document views. The long tail of admin and operational views still renders a bare `role="alert"` message with no recovery path.
- **Impact:** A failed fetch is terminal in most of the product — the user's only recourse is a page reload. Inconsistent error surfaces also make the app feel unfinished in exactly the moments users are already frustrated.
- **Evidence:** `QueryError` import count versus the count of components branching on `isError`.
- **Reproduction:** Force a network failure on an operational list — a message appears with no retry control.
- **Recommended fix:** Replace inline `isError` branches with `QueryError` as those files are touched for other reasons; a dedicated sweep is not warranted at this severity. Keep the filter-aware empty-state distinction where filters exist.
- **Confidence:** Confirmed

---

### UI-025 — Two "Clinic" labels survive the location terminology rename

- **Severity:** Low
- **Category:** Visual Consistency
- **Location:** [`apps/web/src/lib/actionVerbs.ts`](../../apps/web/src/lib/actionVerbs.ts) documents the verb and noun conventions · [`InvoiceList.tsx`](../../apps/web/src/components/clinicalReview/InvoiceList.tsx) line 182 renamed to "Location" · still reading "Clinic": [`InvoiceDetailView.tsx`](../../apps/web/src/components/clinicalReview/InvoiceDetailView.tsx) lines 154–158, [`PaymentDetailView.tsx`](../../apps/web/src/components/clinicalReview/PaymentDetailView.tsx) line 119
- **Issue:** The Delete / Remove / Deactivate verb system was documented in `actionVerbs.ts` and the pending-label overlap was fixed. The noun rename from "Clinic" to "Location" was applied to the invoice list but missed the two detail views.
- **Impact:** Cosmetic. The same field is labeled differently between an invoice list and the invoice detail the user opens from it, which is the most visible possible place for the inconsistency.
- **Evidence:** Grep for "Clinic" in `apps/web/src/components/clinicalReview`.
- **Reproduction:** Compare the location column heading in the invoice list with the same field on invoice detail.
- **Recommended fix:** Rename both labels. If "Clinic" is deliberate billing vocabulary in the detail context, record that exception in `actionVerbs.ts` and close this finding.
- **Confidence:** Confirmed

---

### UI-031 — Positive: in-repo patterns to reuse

- **Severity:** Informational
- **Category:** Accessibility
- **Location:** Multiple
- **Issue:** Not a defect — recorded so future work cites working code instead of inventing new patterns. Every entry was re-confirmed present on 2026-08-20.
- **Impact:** n/a
- **Evidence / good patterns:**
  - `Field` + `useFieldControl` + `FieldError`: correct `aria-invalid` / `aria-describedby` / `role="alert"` wiring — the template for UI-003
  - `Table` with `accessibleName`: sr-only caption, focusable scroll region, default `scope="col"` — the template for UI-016
  - `useClientPagination` + `ClientPagination`: the template for UI-019
  - Clinical Review DataTable in server mode: `page` / `pageSize` / `total` with a real “N rows · Page X of Y” pager
  - `QueryError`: shared error surface with a working Retry
  - Audiogram, trend-line, and Bullseye charts: `role="img"` + `aria-label` + an sr-only data table
  - `OrgList` / `AuthDomainList`: clickable rows with `tabIndex={0}`, `role="link"`, Enter/Space handling
  - `FeeMappingAdmin`: sortable headers as buttons with descriptive `aria-label`
  - `Spinner` and `Skeleton`: `role="status"` with an accessible loading name
  - `AuthInitiatePage`: `autoComplete` email / one-time-code plus `required`
  - `apps/web/src/lib/format.ts`: single source for date, currency, and timezone formatting
- **Reproduction:** n/a
- **Recommended fix:** Treat these as the default templates. They are codified as rules in [engineering-standards.md](engineering-standards.md).
- **Confidence:** Confirmed

---

### UI-032 — Overlap with the security audit

- **Severity:** Informational
- **Category:** Security
- **Location:** [audit.md](audit.md) AUDIT-021
- **Issue:** The operator docs Markdown / Mermaid XSS surface is a UI-rendered risk tracked in the security audit. `packages/core-ui/src/components/markdown/mermaid.tsx` still injects rendered SVG via `dangerouslySetInnerHTML` under `securityLevel: 'strict'`, and `markdown-view.tsx` has no sanitizer. The double-submit concern that this finding originally also covered is resolved — `ReportingHoursAdmin` now disables Save while pending, and no `window.confirm` remains in `apps/web`.
- **Impact:** Deferred to the security remediation track. Recorded here so a core-ui change to the markdown pipeline is recognised as security-relevant.
- **Evidence:** Security audit AUDIT-021; core-ui `mermaid.tsx`.
- **Reproduction:** See AUDIT-021.
- **Recommended fix:** Do not duplicate remediation here. Ensure UI PRs do not regress the AlertDialog and pending-disable patterns.
- **Confidence:** Confirmed

---

## Systemic themes

1. **The primitives got fixed; the call sites did not follow.** This is the defining shape of the remaining work. `Field`, `Table`, `QueryError`, and `ClientPagination` are all correct, and each is adopted in a minority of the places it belongs (UI-003, UI-016, UI-019, UI-023). The original audit's theme was "affordances exist, wiring does not" — remediation improved the affordances and left the wiring roughly half done, so the theme survived its own fix.

2. **Half-adopted patterns are harder to reason about than uniform failures.** When no form had error association, the behaviour was predictable. Now it depends on whether a given form was migrated, and nothing in the code makes the difference visible to a reviewer. Making adoption compiler-enforced or lint-enforced is worth more than another manual sweep.

3. **Brand gold is settled for focus and unsettled for text.** Moving the focus ring to night-700 on an `outline` fixed the systemic keyboard problem and held up under re-verification. The remaining gold problem is textual: `--accent-foreground` on the accent tint at 3.53:1 (UI-007).

4. **Some tokens cannot be fixed, only constrained.** No text colour clears 4.5:1 on the solid `--warning` amber. The correct output is a rule about where the token may be used, not a new value — which is why UI-007's recommendation is partly a charter rule.

5. **Data volume policy is now half-defined.** Clinical lists paginate server-side (offset + COUNT) and admin lists paginate client-side, but the operational family does neither. The inversion the original audit found is fixed; the coverage gap replaced it.

---

## Priority remediation roadmap

| Priority | IDs                    | Theme                                                                                                                                  |
| -------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| P1       | UI-003, UI-012, UI-014 | Finish the `Field` migration — one change closes the error-association, dialog-select labeling, and toast-only-error findings together |
| P1       | UI-016                 | Pass `accessibleName` on every data table; consider making the prop required                                                           |
| P1       | UI-019                 | Apply `ClientPagination` to the five remaining operational lists                                                                       |
| P2       | UI-007                 | Fix `--accent-foreground`; make "no text on solid warning" a charter rule                                                              |
| P2       | UI-013                 | Required-field indication and `aria-required` via `FieldLabel`                                                                         |
| P2       | UI-023, UI-025         | Adopt `QueryError` opportunistically; finish the Clinic → Location rename                                                              |

---

## What looked healthy

Verified present as of 2026-08-20.

**Focus, tokens, and motion**

- Light `--ring` is night-700 `#2a364e` at 11.48:1 on the page background; the indicator is built on `outline` with a per-density offset, and no `ring-offset-*` usage remains anywhere in `packages/` or `apps/`.
- `--muted-foreground` clears AA in both themes: 5.25:1 on light background, 5.53:1 on light card, 6.35:1 and 5.43:1 dark.
- `--input` reaches 3.81:1 on card; dark `--destructive` and `--success` clear AA as text at 5.48:1 and 7.96:1.
- `--subtle-foreground` was deleted rather than left as a failing unused token.
- `.text-caption` was raised from 9px to 12px.
- A global `prefers-reduced-motion: reduce` block zeroes animations, transitions, and scroll behaviour, which covers the Radix overlays and the skeleton pulse without per-component work.

**Structure and wayfinding**

- Skip link targets `#main-content`; `SidebarInset` renders the single `<main>` with `tabIndex={-1}` so it can receive programmatic focus.
- `RouteFocusReset` moves focus and resets scroll on pathname change.
- Document title is set at runtime as `${pageTitle} · Quiver`; the header breadcrumb shows a real page name.
- The sidebar is a `<nav aria-label="Primary">`, active links carry `aria-current="page"`, and `SidebarTrigger` has an accessible name.
- `AuthShell` renders a `<main>` and auth pages render a real `<h1>` via `CardTitle asChild`.
- Docs route heading order is correct — the aside label is a styled `<p>`, not a competing `<h2>`.

**Components and data**

- Clinical CDR lists use the shared DataTable in server mode against `{ items, page, pageSize, total }`, so the pager can state the real row count and jump to first/last page.
- `Skeleton` announces itself with `role="status"`, so the loading gates are no longer silent.
- Audiogram and trend charts expose `role="img"` with an `aria-label` and a paired sr-only data table; the audiogram's disabled Recharts accessibility layer is now a documented decision rather than an oversight.
- Touch targets meet SC 2.5.8: button `xs` is 28px with a 24px floor, tree expand controls are 24×24, and the sidebar action's `after:-inset-2` hit slop is no longer removed at desktop breakpoints.
- `ActionTabs` implements the full WAI-ARIA tabs pattern — `aria-controls`, roving `tabIndex`, arrow/Home/End keys, and `role="tabpanel"`.
- `MenubarTrigger` has a real focus indicator.
- All destructive actions route through `AlertDialog`; zero `window.confirm` remain in `apps/web`.
- Truncated cells carry `title` attributes for the full value.
- `apps/web/src/lib/format.ts` is the single source for date, currency, and timezone formatting, with `billingFormatters.ts` and `chartFormat.ts` delegating to it and no stray `toLocaleDateString` in consumers.
- `useIsMobile` initialises from `matchMedia`, eliminating the first-paint desktop-sidebar flash.
- The ztheme showcase now covers all 56 core-ui primitives; the 13-primitive gap is closed.

---

## Appendix: contrast matrix (recomputed 2026-08-20)

Ratios from OKLCH → sRGB conversion, cross-checked against the hex annotations in `globals.css`. Thresholds: **4.5:1** body text, **3:1** non-text UI and focus indicators.

| Pair                                                           | Ratio | Threshold   | Pass?                           |
| -------------------------------------------------------------- | ----- | ----------- | ------------------------------- |
| Light foreground on background (`#2a364e` / `#faf9f5`)         | 11.48 | 4.5 text    | Yes                             |
| Light muted-foreground on background (`#5f697c`)               | 5.25  | 4.5 text    | Yes                             |
| Light muted-foreground on card (`#5f697c` / `#ffffff`)         | 5.53  | 4.5 text    | Yes                             |
| Light accent-foreground on accent tint (`#a87800` / `#fff3c4`) | 3.53  | 4.5 text    | **No** — UI-007                 |
| Light ring on background (`#2a364e` / `#faf9f5`)               | 11.48 | 3 non-text  | Yes                             |
| Light input border on card (`#7b8394` / `#ffffff`)             | 3.81  | 3 non-text  | Yes                             |
| Light border on background (`#e8e4dc` / `#faf9f5`)             | 1.20  | 3 non-text  | **No** — decorative by decision |
| White on warning solid (`#ffffff` / `#d97706`)                 | 3.19  | 4.5 if text | **No** — UI-007                 |
| Warning-foreground on warning solid (`#92400e` / `#d97706`)    | 2.23  | 4.5 if text | **No** — UI-007                 |
| Sidebar mist on Nightfall (`#c8d0e0` / `#2a364e`)              | 7.81  | 4.5 text    | Yes                             |
| Sidebar gold label on Nightfall (`#ffbd27` / `#2a364e`)        | 7.23  | 3 non-text  | Yes                             |
| Dark foreground on background (`#e8ecf4` / `#2a364e`)          | 10.22 | 4.5 text    | Yes                             |
| Dark muted-foreground on background (`#b7bcc6`)                | 6.35  | 4.5 text    | Yes                             |
| Dark muted-foreground on card (`#b7bcc6` / `#33405c`)          | 5.43  | 4.5 text    | Yes                             |
| Dark destructive on background (`#e69c8f`)                     | 5.48  | 4.5 text    | Yes                             |
| Dark success on background (`#9fdece`)                         | 7.96  | 4.5 text    | Yes                             |
| Dark ring gold on background (`#ffbd27` / `#2a364e`)           | 7.23  | 3 non-text  | Yes                             |

`--subtle-foreground` was removed from the token set and no longer appears in this matrix.

---

## Appendix: scope and limitations

- No axe-core, Playwright, or VoiceOver scripted run was performed in either pass; screen-reader behaviour notes are inferred from DOM semantics.
- Visual zoom / 200% reflow and device-lab mobile testing were not performed; responsive findings are drawn from breakpoints and `useIsMobile` code.
- `apps/ztheme` was checked for primitive coverage only, not audited as an end-user product.
- Nothing under `_sandbox/` was read or referenced.
- Contrast math uses sRGB relative luminance on gamut-mapped OKLCH. Browser rendering differences are negligible at these margins, with the caveat that `--accent-foreground` at 3.53:1 is far enough below 4.5:1 that no rendering nuance rescues it.
