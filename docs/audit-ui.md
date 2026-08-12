# Quiver Application UI / UX Audit

**Date:** 2026-08-05  
**Scope:** `apps/web`, `packages/core-ui`  
**Out of scope:** `apps/apex`, `apps/care` (guest delivery SPAs), `apps/api`, `infra/`  
**Related:** [apps/ztheme](../apps/ztheme) is not audited as a product surface; showcase coverage gaps versus core-ui primitives are recorded as informational (UI-030).  
**Depth:** Accessibility (WCAG 2.2 AA expectations), visual and interaction consistency, and responsive / edge-case behavior traced end-to-end through auth → shell → clinical review → admin forms.  
**Method:** Static code-path verification against the live tree. Contrast ratios are computed from OKLCH token values in `packages/core-ui/src/styles/globals.css` via a throwaway local conversion that reproduces the file’s own hex annotations. No runtime axe/Playwright scan was performed. Findings labeled **Needs Verification** were not fully exercised at runtime.

Cross-references to the security audit ([docs/audit.md](./audit.md)) are noted where UI findings overlap (notably AUDIT-021 Markdown/Mermaid surface and AUDIT-027 double-submit guards).

---

## Executive summary

Quiver’s design system is unusually intentional — branded OKLCH tokens, chamfer geometry, semantic alert/callout variants, and a full shadcn/Radix primitive set in `@quiver/core-ui`. The accessibility story is the inverse of what that investment suggests: **the primitives already expose the right affordances, and `apps/web` largely does not wire them.**

`Input` already styles `aria-invalid`; `FieldError` already has `role="alert"`; `TableCaption` and `Pagination` are already exported; `SidebarTrigger` already has sr-only “Toggle Sidebar”; `Spinner` already announces loading. None of these are used consistently at the call sites that matter. Remediation is therefore cheaper than the finding count implies — most fixes are wiring or token adjustments, not new abstractions.

The highest-impact gaps are:

1. **Focus indicators are effectively invisible on light surfaces** (gold ring at ~1.3:1 after `/50` opacity).
2. **Secondary text fails WCAG AA** (`--muted-foreground` at 2.98:1 on page background across 694 class usages).
3. **Form validation is not programmatically associated with controls** (zero `aria-invalid` / `aria-describedby` in `apps/web`).
4. **Wayfinding compounds**: static document title, brand wordmark instead of page breadcrumb, no skip link, no route-change focus or scroll reset — especially damaging on mobile.
5. **Clinical lists silently truncate at 50 rows** with no pagination UI despite API cursor support — a correctness issue as well as an accessibility one.

| Severity      | Count |
| ------------- | ----- |
| Critical      | 0     |
| High          | 5     |
| Medium        | 14    |
| Low           | 10    |
| Informational | 3     |

---

## Architecture (UI request path)

```mermaid
flowchart TD
  Login["AuthInitiatePage OTP"] --> SelectOrg[SelectOrgPage]
  SelectOrg --> Shell[ShellSelector]
  Shell --> AppShell["AppShell + SiteHeader + Sidebar"]
  AppShell --> Main["SidebarInset main"]
  Main --> Gates["ProtectedRoute / RequireFeature / AdminGate"]
  Gates --> Page["Route view"]
  Page --> Forms["RHF + Field / Dialog"]
  Page --> Tables["Table / lists"]
  Page --> Charts["Audiogram / Bullseye / ASI / Recharts"]
  Forms --> Toast[Sonner]
```

Five flows were traced end-to-end: OTP login through org selection into the shell; sidebar navigation and org switching; clinical review list → patient detail → charts; an admin create/edit mutation from open through validation failure to toast; and destructive delete confirmation patterns.

---

## Findings

Findings are ordered by severity, then by category. IDs are `UI-00N` so they never collide with `AUDIT-00N` in [docs/audit.md](./audit.md).

> Finding headings wrapped in ~~strikethrough~~ have been remediated in code. Unstruck headings remain open or informational. Where remediation research invalidated a finding's original analysis, a **Correction** bullet is appended; the original text is preserved unchanged.

---

### ~~UI-001 — Focus indicator is effectively invisible on light surfaces~~

- **Severity:** High
- **Category:** Accessibility
- **Location:**
  - [`packages/core-ui/src/styles/globals.css`](../packages/core-ui/src/styles/globals.css) — `--ring: oklch(0.837 0.164 81.6)` / `#ffbd27` (line 228)
  - [`packages/core-ui/src/components/ui/button.tsx`](../packages/core-ui/src/components/ui/button.tsx) — `focus-visible:ring-ring/50` (line 8)
  - 22 usages of `ring-ring/50` across core-ui primitives (input, checkbox, select, tabs, tree, etc.)
- **Issue:** The brand focus ring is Golden Treasure gold. On the warm page background `#faf9f5`, full-opacity gold contrasts at **1.59:1**. With the standard `ring-ring/50` blend the effective ring is approximately `#fddb8e` at **1.27:1**. WCAG 2.2 SC 1.4.11 and 2.4.11 require **3:1** for non-text focus indicators. The same ring passes on the Nightfall sidebar (7.23:1), so the failure is light-surface-specific.
- **Impact:** Keyboard users cannot reliably see which control has focus anywhere on light cards and page chrome — buttons, inputs, selects, tabs, tree nodes. This is a systemic blocker for keyboard-only operation of the entire product.
- **Evidence:** Token hex annotation `#ffbd27`; button/input default focus classes use `focus-visible:ring-3 focus-visible:ring-ring/50`. Contrast computed from OKLCH→sRGB conversion validated against the stylesheet’s hex comments.
- **Reproduction:**
  1. Open any authenticated page in light mode.
  2. Tab through the header, sidebar (if focusable), and a form.
  3. Observe that the gold focus ring is nearly indistinguishable from the warm background.
- **Recommended fix:** Change light-mode `--ring` to a Nightfall or Nightfall-Steel value that clears 3:1 on both `--background` and `--card` (e.g. `#2a364e` or `#4a5a78`), keep gold as `--sidebar-ring`, and prefer `ring-ring` (full opacity) or `ring-ring/80` over `/50` on light surfaces. Verify dark mode separately (gold on Nightfall already passes).
- **Correction (remediation):** The recommended fix is incomplete. At `ring-ring/50`, even Nightfall blends to ~2.77:1 and still fails; the alternate `#4a5a78` also misses 3:1 at that opacity. A Nightfall ring drawn directly against a Nightfall primary button is **1.00:1** on its inner edge. Remediation changed light `--ring` to night-700 `#2a364e`, raised opacity to full `ring-ring`, and added `ring-offset-2 ring-offset-background` across the 22 primitives so a light gap separates the ring from dark-filled controls (~11.48:1 on both edges). Gold remains `--sidebar-ring` only.
- **Correction (follow-up):** The `ring` + `ring-offset` remediation held its contrast but was rejected on appearance: `ring-offset` paints an opaque band in `--background` between the control border and the ring, so a focused control rendered as three stacked bands (border, light gap, ring). The indicator is now built on `outline` instead, which is also paint-only and keeps the same night-700 colour and 2px minimum thickness. Because `outline-offset` leaves a transparent gap rather than painting one, dark-filled controls keep the separation that earned the ~11.48:1 figure without the triple-band look. Three offsets are used: `outline-offset-0` where the outline merges with an existing border (form fields, `Item`, OTP slots), `outline-offset-2` for standalone controls that need separation from a dark fill (buttons, badges, checkbox/radio/switch, toggle, slider thumb), and a negative offset for full-bleed rows where an outward ring would overlap neighbours or be clipped by an `overflow-hidden` ancestor (tree rows, tab triggers, sidebar items, scroll-area viewport). No `ring-offset-*` usages remain in `packages/` or `apps/`.
- **Confidence:** Confirmed

---

### ~~UI-002 — `--muted-foreground` fails WCAG AA for body text (light and dark)~~

- **Severity:** High
- **Category:** Accessibility
- **Location:**
  - [`packages/core-ui/src/styles/globals.css`](../packages/core-ui/src/styles/globals.css) — `--muted-foreground: #8892a4` (lines 204, 296)
  - 554 `text-muted-foreground` class usages in `apps/web`, 140 in `packages/core-ui`
  - Also used as `placeholder:text-muted-foreground` on [`input.tsx`](../packages/core-ui/src/components/ui/input.tsx)
- **Issue:** Light mode ratios: **2.98:1** on `--background`, **3.14:1** on `--card` (need 4.5:1 for body text). Dark mode: **3.86:1** on background, **3.30:1** on cards. The same token colors helper text, empty-state copy, table metadata, card descriptions, placeholders, and alert/callout descriptions.
- **Impact:** Large volumes of instructional and secondary UI text are below AA. Users with moderate low vision lose form hints, empty-state guidance, and status labels. Placeholder-only fields (see UI-012) become especially inaccessible.
- **Evidence:** OKLCH values convert to the annotated hex `#8892a4`. Grep counts above. [`CardDescription`](../packages/core-ui/src/components/ui/card.tsx) and [`AlertDescription`](../packages/core-ui/src/components/ui/alert.tsx) hard-code `text-muted-foreground`.
- **Reproduction:** Inspect any clinical list empty state or auth card description in a contrast checker against `#faf9f5` / `#ffffff`.
- **Recommended fix:** Darken light `--muted-foreground` to at least ~4.5:1 on both background and card (approximately Nightfall Steel `#4a5a78` or darker). Raise dark-mode muted text similarly. Reserve a separate token for decorative captions if a lighter gray is desired, and do not use it for instructional copy. Re-check alert/callout descriptions on tint backgrounds after the change.
- **Confidence:** Confirmed

---

### ~~UI-003 — Form validation errors are not associated with inputs~~

- **Severity:** High
- **Category:** Accessibility
- **Location:**
  - [`packages/core-ui/src/components/ui/field.tsx`](../packages/core-ui/src/components/ui/field.tsx) — `FieldError` has `role="alert"` (lines 199–207) but no `id` / association helper
  - [`packages/core-ui/src/components/ui/input.tsx`](../packages/core-ui/src/components/ui/input.tsx) — `aria-invalid:` styling exists; never set from `apps/web`
  - [`apps/web/src/lib/formErrors.ts`](../apps/web/src/lib/formErrors.ts) — `notifyFormErrors` toasts only; no `setFocus`
  - Canonical pattern: [`apps/web/src/components/users/AddUserForm.tsx`](../apps/web/src/components/users/AddUserForm.tsx)
  - Divergent pattern: [`apps/web/src/components/operational/ContactForm.tsx`](../apps/web/src/components/operational/ContactForm.tsx) — raw `<p className="text-destructive">`
- **Issue:** Across `apps/web`: **zero** `aria-invalid`, **zero** production `aria-describedby` (one test-only hit), **zero** `setFocus` / `form.setFocus` on invalid submit. Many forms render errors as plain `<p>` without `role="alert"`. Invalid submit feedback is often a Sonner toast via `notifyFormErrors` that auto-dismisses.
- **Impact:** Screen-reader users are not told which field failed or why when focus remains on the submit button. Keyboard users are not moved to the first invalid control. Sighted users may only see a fleeting toast.
- **Evidence:** Workspace grep of `aria-invalid`, `aria-describedby`, and `setFocus` in `apps/web/src`. `Field` sets `data-invalid` for CSS only.
- **Reproduction:**
  1. Open Add User or Contact create dialog.
  2. Submit empty required fields.
  3. Observe toast; inspect DOM — inputs lack `aria-invalid` and error text is not referenced by `aria-describedby`.
- **Recommended fix:** Extend `Field` / form helpers so that when `fieldState.invalid` is true the control receives `aria-invalid={true}` and `aria-describedby` pointing at a stable `FieldError` id. Prefer `FieldError` over raw `<p>`. On `onInvalid`, call `form.setFocus` on the first errored name (in addition to or instead of toast-only feedback).
- **Confidence:** Confirmed

---

### ~~UI-004 — Clinical CDR lists silently cap at 50 rows with no pagination~~

- **Severity:** High
- **Category:** Reliability
- **Location:**
  - [`apps/web/src/components/clinicalReview/PatientList.tsx`](../apps/web/src/components/clinicalReview/PatientList.tsx) — `limit: 50` (line 64)
  - [`InvoiceList.tsx`](../apps/web/src/components/clinicalReview/InvoiceList.tsx) (line 103), [`LineItemList.tsx`](../apps/web/src/components/clinicalReview/LineItemList.tsx) (line 42), [`PaymentList.tsx`](../apps/web/src/components/clinicalReview/PaymentList.tsx) (line 108), [`BullseyePatientPicker.tsx`](../apps/web/src/components/bullseye/BullseyePatientPicker.tsx) (line 42)
  - [`packages/core-ui/src/components/ui/pagination.tsx`](../packages/core-ui/src/components/ui/pagination.tsx) — labeled `<nav aria-label="pagination">` with `aria-current` — **imported zero times in `apps/web`**
- **Issue:** API list endpoints support `limit` (default 50, max 100) and cursor pagination, but the web app hard-codes `limit: 50` and never renders next/previous or “load more.” Users receive a truncated result set with no indication that more rows exist.
- **Impact:** Clinical review and Bullseye patient picking can omit patients, invoices, payments, or line items beyond the first page. In a PHI/clinical workflow this is a correctness failure, not merely a UX polish issue.
- **Evidence:** Five web call sites pass `limit: 50`; no `cursor` usage in `apps/web`; Pagination primitive unused.
- **Reproduction:** Populate a practice with >50 patients; open Clinical Data Review — only the first page appears with no pager.
- **Recommended fix:** Surface API cursors with the existing `Pagination` primitive (or infinite scroll with an announced “Showing N of M+” status). Always show when results were truncated. Do not raise the hard cap without a paging affordance.
- **Correction (remediation):** The numbered `Pagination` primitive and an “N of M+” status are impossible against the CDR API: controllers return a forward-only `nextCursor` (last row slug) with no `total` and no `offset`/`page` params. Remediation uses `useInfiniteQuery` + a **Load more** button and a “Showing N (more available)” status instead.
- **Confidence:** Confirmed

---

### ~~UI-005 — Compound wayfinding failure: static title, brand breadcrumb, no skip link, no route focus~~

- **Severity:** High
- **Category:** Accessibility
- **Location:**
  - [`apps/web/index.html`](../apps/web/index.html) — `<title>Quiver</title>` (line 13); no runtime title updates in `apps/web`
  - [`apps/web/src/shells/ShellSelector.tsx`](../apps/web/src/shells/ShellSelector.tsx) — `title` is brand wordmark (≈ line 167)
  - [`packages/core-ui/src/layouts/app-shell/site-header.tsx`](../packages/core-ui/src/layouts/app-shell/site-header.tsx) — breadcrumb `hidden sm:block` (line 53)
  - Repo-wide: **no** skip-to-content link; **no** `ScrollRestoration` / scroll-to-top on pathname change; **no** route-change focus management
  - Sidebar active state: `data-active` only — `aria-current="page"` appears in breadcrumb/pagination primitives but **not** on sidebar nav links ([`nav-main.tsx`](../packages/core-ui/src/layouts/app-shell/nav-main.tsx))
- **Issue:** After client-side navigation, document title stays “Quiver,” focus is not moved into main content, main pane scroll position is retained, and the header “breadcrumb” shows the logo rather than the page name (and is hidden below `sm`). There is no skip link past the sticky header/sidebar. Sidebar current page is not exposed as `aria-current`.
- **Impact:** Screen-reader and keyboard users lose page identity after navigation — especially on mobile where the header breadcrumb is hidden. Skip-link absence forces tabbing through the entire chrome on every page. Combined with UI-001 (invisible focus), keyboard wayfinding is severely degraded.
- **Evidence:** Grep for `document.title`, `ScrollRestoration`, `skip to content`, `aria-current` in `apps/web` and layouts; SiteHeader/ShellSelector as cited.
- **Reproduction:** Navigate Clinical Review → Patient → back to Invoices with a screen reader; note unchanged title and focus remaining on the previously focused control if still mounted.
- **Recommended fix:** Add a skip link targeting `SidebarInset`/`main`; set `document.title` (or a small route meta helper) per view; on pathname change, focus the main landmark (or page `h1`) and reset main scroll; pass a real page title into `SiteHeader`; set `aria-current="page"` on active `SidebarMenuButton` links (mirror `BreadcrumbPage` / `PaginationLink`).
- **Correction (remediation):** `SidebarInset` already renders the `<main>` landmark; remediation only needed `id="main-content"` and `tabIndex={-1}`, plus the skip link, nav landmark, title/breadcrumb, and route focus/scroll reset. The finding’s implication that main was missing overstated the gap.
- **Confidence:** Confirmed

---

### ~~UI-006 — No `prefers-reduced-motion` support despite pervasive enter/exit animations~~

- **Severity:** Medium
- **Category:** Accessibility
- **Location:**
  - [`packages/core-ui/src/styles/globals.css`](../packages/core-ui/src/styles/globals.css) — `@import 'tw-animate-css'` (line 2)
  - Dialog, sheet, popover, tooltip, drawer, combobox, skeleton (`animate-pulse`), input-otp caret blink
  - Repo-wide grep: **zero** `prefers-reduced-motion` / `motion-reduce`
- **Issue:** Overlay open/close animations and pulsing skeletons always run. WCAG 2.2 SC 2.3.3 (Animation from Interactions, AAA) and common AA expectations for vestibular safety are unmet.
- **Impact:** Users who enable reduced motion at the OS level still receive zoom/slide/fade animations and pulsing skeletons.
- **Evidence:** Global grep empty; animation classes on Radix overlay primitives.
- **Reproduction:** Enable “Reduce motion” in macOS Accessibility; open any Dialog — entrance animation still plays.
- **Recommended fix:** Add a global CSS rule (or Tailwind `motion-reduce:` utilities) that disables `animation`/`transition` for `prefers-reduced-motion: reduce`, and swap Skeleton pulse for a static muted block under that media query.
- **Confidence:** Confirmed

---

### ~~UI-007 — Non-text UI contrast failures: borders, inputs, and warning solid fills~~

- **Severity:** Medium
- **Category:** Accessibility
- **Location:** [`packages/core-ui/src/styles/globals.css`](../packages/core-ui/src/styles/globals.css) — `--border` `#e8e4dc` (1.20:1 vs background), `--input` `#c8c4bc` (1.74:1 vs card), `--warning` `#d97706` with white text (≈3.18:1), dark `--destructive` / `--success` as body text (≈3.6 / 3.96:1)
- **Issue:** Default borders and input outlines fail SC 1.4.11 (3:1) against adjacent surfaces. White-on-warning solid fill fails 4.5:1 if used for text. Dark-mode destructive/success as text colors are below AA.
- **Impact:** Form field boundaries are hard to perceive for low-vision users; warning/status text may be illegible depending on variant usage.
- **Evidence:** Contrast matrix from token hex values (see Method).
- **Reproduction:** View a bordered card and text input on `#faf9f5` / white in a contrast tool.
- **Recommended fix:** Darken `--input` (and optionally `--border` for interactive edges) to ≥3:1 against card/background. Prefer tint+foreground pairs for warning/destructive text rather than white on amber. Brighten dark-mode destructive/success text tokens to ≥4.5:1 when used as foreground.
- **Correction (remediation):** `--border` was left unchanged — it is decorative separation, not a control boundary, so SC 1.4.11’s 3:1 does not apply. Solid `--warning` fill fails with **both** white (~3.19:1) and Nightfall (~3.80:1) text, so no text-color swap rescues it; warning UI already routes through `--warning-tint` / `--warning-foreground` (6.37:1). `--input` darkened to night-400; dark `--destructive`/`--success` raised to red-300 / forest-200.
- **Confidence:** Confirmed

---

### ~~UI-008 — Sidebar lacks a `nav` landmark; header toggle has no accessible name~~

- **Severity:** Medium
- **Category:** Accessibility
- **Location:**
  - [`packages/core-ui/src/layouts/app-shell/app-sidebar.tsx`](../packages/core-ui/src/layouts/app-shell/app-sidebar.tsx) — `Sidebar` / `SidebarContent` only
  - [`packages/core-ui/src/layouts/app-shell/site-header.tsx`](../packages/core-ui/src/layouts/app-shell/site-header.tsx) lines 41–48 — icon-only `Button` with no `aria-label` / sr-only text
  - Contrast: [`sidebar.tsx` `SidebarTrigger`](../packages/core-ui/src/components/ui/sidebar.tsx) lines 248–266 includes `<span className="sr-only">Toggle Sidebar</span>`
  - [`breadcrumb.tsx`](../packages/core-ui/src/components/ui/breadcrumb.tsx) correctly uses `<nav aria-label="breadcrumb">`
- **Issue:** Primary app navigation is not exposed as a navigation landmark. The control users actually click to open the sidebar (SiteHeader) is unnamed to assistive tech, while the unused/alternate `SidebarTrigger` is correctly labeled.
- **Impact:** Screen-reader landmark navigation cannot jump to “Navigation.” The header menu button may be announced as an unlabeled button.
- **Evidence:** AppSidebar structure; SiteHeader button vs SidebarTrigger.
- **Reproduction:** Open VoiceOver rotor → Landmarks on an authenticated page — no Navigation landmark for the sidebar. Focus the header panel icon — no name.
- **Recommended fix:** Wrap sidebar content in `<nav aria-label="Primary">` (or set on `SidebarContent`). Add `aria-label="Toggle sidebar"` (or reuse SidebarTrigger) on the SiteHeader button. Optionally close the mobile sheet on `Link` navigation via `setOpenMobile(false)`.
- **Correction (remediation):** Same as UI-005 — `SidebarInset` already provided `<main>`; only the sidebar `<nav>` landmark and the unnamed header toggle were genuine gaps. Both are fixed (`<nav aria-label="Primary">` + `SidebarTrigger`).
- **Confidence:** Confirmed

---

### ~~UI-009 — Loading skeletons are silent to assistive technology~~

- **Severity:** Medium
- **Category:** Accessibility
- **Location:**
  - [`packages/core-ui/src/components/ui/skeleton.tsx`](../packages/core-ui/src/components/ui/skeleton.tsx) — bare pulsing `div`
  - [`apps/web/src/routes/ProtectedRoute.tsx`](../apps/web/src/routes/ProtectedRoute.tsx) lines 9–15 — typical gate pattern
  - ~60 files in `apps/web` import `Skeleton`; ~17 import `Spinner` (which correctly sets `role="status"` + `aria-label="Loading"`)
- **Issue:** Auth gates and most list/detail loading states render silent skeletons. There is no `aria-busy`, `role="status"`, or visually hidden “Loading” text.
- **Impact:** Screen-reader users hear no change when a route begins loading and may assume the UI is idle or broken.
- **Evidence:** Skeleton primitive source; ProtectedRoute; import counts.
- **Reproduction:** Enable VoiceOver; navigate to a slow route that shows skeletons — no loading announcement.
- **Recommended fix:** Prefer `Spinner` (or wrap Skeleton regions in `role="status"` with sr-only “Loading”) for full-page and section loads. Set `aria-busy="true"` on the busy region while queries are pending.
- **Confidence:** Confirmed

---

### ~~UI-010 — Auth shell and auth pages lack `<main>` and heading outline~~

- **Severity:** Medium
- **Category:** Accessibility
- **Location:**
  - [`packages/core-ui/src/layouts/auth-shell/AuthShell.tsx`](../packages/core-ui/src/layouts/auth-shell/AuthShell.tsx) — div-only layout, no `<main>`
  - [`packages/core-ui/src/components/ui/card.tsx`](../packages/core-ui/src/components/ui/card.tsx) — `CardTitle` renders `<div>` (lines 43–53)
  - [`apps/web/src/routes/auth/AuthInitiatePage.tsx`](../apps/web/src/routes/auth/AuthInitiatePage.tsx), [`SelectOrgPage.tsx`](../apps/web/src/routes/auth/SelectOrgPage.tsx) — titles via `CardTitle`
- **Issue:** Unauthenticated flows have no main landmark and no `h1`. Visually prominent titles are not in the heading outline.
- **Impact:** Screen-reader users landing on login cannot jump to main content or discover a page heading.
- **Evidence:** AuthShell structure; CardTitle element type; auth pages.
- **Reproduction:** Open `/auth/initiate` with a heading rotor — no h1.
- **Recommended fix:** Wrap AuthShell content column in `<main>`. Render auth titles as `<h1>` (either change CardTitle to accept `asChild`/heading level, or use a real heading beside/instead of CardTitle on auth screens).
- **Confidence:** Confirmed

---

### ~~UI-011 — Touch targets at or below 24×24 CSS px~~

- **Severity:** Medium
- **Category:** Accessibility
- **Location:**
  - [`button.tsx`](../packages/core-ui/src/components/ui/button.tsx) — `xs` / `icon-xs` = `h-6` / `size-6` (24px); default `h-8` (shrunk from upstream `h-9`)
  - [`tree.tsx`](../packages/core-ui/src/components/ui/tree.tsx) — expand chevron `size-4` (16px), `tabIndex={-1}`
  - [`sidebar.tsx`](../packages/core-ui/src/components/ui/sidebar.tsx) — menu actions `w-5` (20px); `md:after:hidden` removes expanded hit slop on desktop
  - [`action-tabs.tsx`](../packages/core-ui/src/components/ui/action-tabs.tsx) — nested `ActionTabAction` with `p-0.5`
- **Issue:** WCAG 2.2 SC 2.5.8 Target Size (Minimum) requires 24×24 CSS pixels (with exceptions). Several interactive controls sit at or under that floor, some without adequate spacing exceptions.
- **Impact:** Users with motor impairments or touch input miss small icon buttons in dense admin/tree UIs.
- **Evidence:** Size variant classes as cited.
- **Reproduction:** Measure `icon-xs` buttons and tree chevrons in DevTools.
- **Recommended fix:** Raise `icon-xs` / `xs` to at least 24×24 with adequate spacing, or provide larger hit areas via invisible padding that is not removed at `md`. Keep keyboard alternatives for tree expand (already present) but enlarge the pointer target.
- **Confidence:** Confirmed

---

### ~~UI-012 — Placeholder-only and unwired labels on high-traffic forms~~

- **Severity:** Medium
- **Category:** Accessibility
- **Location:**
  - [`apps/web/src/components/locations/LocationForm.tsx`](../apps/web/src/components/locations/LocationForm.tsx) lines 723–767 — address/phone inputs use placeholders under a group label only
  - [`apps/web/src/routes/workflows/index.tsx`](../apps/web/src/routes/workflows/index.tsx) lines 49–58 — recipient name/email inputs with placeholders only
  - Select/Combobox fields across operational forms — `FieldLabel` without `htmlFor` / control `id` (widespread)
- **Issue:** Multiple inputs lack per-field accessible names. Placeholders disappear on type and are not a substitute for `<label>`. Select triggers are often unlabeled programmatically.
- **Impact:** Autofill, voice control, and screen readers cannot reliably identify fields. Address and guest-workflow forms are particularly affected.
- **Evidence:** Code excerpts above; Select labeling pattern in e.g. VendorContractForm.
- **Reproduction:** Inspect LocationForm address inputs — no `id`/`htmlFor` pairing per field.
- **Recommended fix:** Give every input a `FieldLabel htmlFor` + matching `id` (or `aria-labelledby`). For Selects, set `id` on `SelectTrigger` and wire the label. Keep placeholders as examples only.
- **Confidence:** Confirmed

---

### ~~UI-013 — Sparse `autoComplete` and no upfront required-field indication~~

- **Severity:** Medium
- **Category:** Accessibility
- **Location:**
  - `autoComplete` set in only **6** files under `apps/web` (auth email/OTP, AddUser email, LocationForm street-address, EhrConnectionPanel `off`, auth-domain secret fields)
  - HTML `required` only on auth email/OTP; **zero** `aria-required`; no asterisk convention in labels
- **Issue:** CRM-style Contact/Vendor/Org profile name, email, phone, and address fields omit autocomplete tokens. Requiredness is discovered only after failed validation (often via toast — UI-003).
- **Impact:** Worse password-manager/autofill behavior; cognitive load for required fields; WCAG 1.3.5 / 3.3.2 expectations unmet on staff forms.
- **Evidence:** Grep of `autoComplete`, `required`, `aria-required` in `apps/web`.
- **Reproduction:** Open ContactForm — name/email/phone lack autocomplete attributes.
- **Recommended fix:** Add appropriate `autoComplete` values (`email`, `name`, `tel`, `address-line1`, etc.) on staff CRM forms. Mark required fields with `aria-required` and a visible indicator before submit.
- **Confidence:** Confirmed

---

### ~~UI-014 — Dialogs missing `DialogDescription`; toasts as primary error channel~~

- **Severity:** Medium
- **Category:** Accessibility
- **Location:**
  - Example: [`ReportingHoursAdmin.tsx`](../apps/web/src/components/reporting/ReportingHoursAdmin.tsx) lines 170–173 — `DialogTitle` only
  - Also missing description in Overrides/Defaults “Advanced” dialogs, AddRelationshipDialog, some admin list dialogs
  - [`packages/core-ui/src/components/ui/sonner.tsx`](../packages/core-ui/src/components/ui/sonner.tsx) + `<Toaster closeButton />` in App.tsx — default ~4s auto-dismiss, no error persistence override
- **Issue:** Radix Dialog expects a description for an accessible name/description pair; several dialogs omit it. Important validation and mutation errors are often toast-only and disappear quickly.
- **Impact:** Screen readers may announce incomplete dialog context; users can miss errors that vanish with the toast.
- **Evidence:** ReportingHoursAdmin excerpt; DialogContent vs DialogDescription usage skew (~179 vs ~144 references); Sonner defaults.
- **Reproduction:** Open “Add provider assignment” — no DialogDescription in DOM; submit invalid form — toast only.
- **Recommended fix:** Add `DialogDescription` (visually muted or `sr-only`) to every dialog. For blocking validation, keep inline `FieldError` and do not rely solely on toast. Consider longer duration or sticky toasts for `toast.error`.
- **Confidence:** Confirmed

---

### ~~UI-015 — Inconsistent destructive confirmation~~

- **Severity:** Medium
- **Category:** Visual Consistency
- **Location:**
  - AlertDialog used for deactivate user/location/vendor/contact/equipment/license/contract, auth domain delete, etc.
  - Immediate delete (no confirm): [`PracticeDocumentsView.tsx`](../apps/web/src/components/operational/PracticeDocumentsView.tsx) `onDelete`, [`OrgDocumentsView.tsx`](../apps/web/src/components/operational/OrgDocumentsView.tsx), [`DocumentsPanel.tsx`](../apps/web/src/components/operational/DocumentsPanel.tsx)
  - [`VcpPlanDetailView.tsx`](../apps/web/src/components/vcp/VcpPlanDetailView.tsx) line 115 — `window.confirm('Delete this plan?')`
  - VCP structure tree / Archimedes scenario deletes — immediate in several paths
- **Issue:** Same class of irreversible (or hard-to-undo) actions uses AlertDialog, native confirm, or no prompt depending on feature area. Destructive buttons are often color/icon only.
- **Impact:** Users can accidentally remove documents or plan structure nodes. Inconsistent patterns train users to click through without reading.
- **Evidence:** Document delete handlers call `mutateAsync` directly; VCP uses `window.confirm`.
- **Reproduction:** Click remove on a practice document — no confirmation dialog.
- **Recommended fix:** Standardize on `AlertDialog` for all destructive/deactivate actions. Prefer `variant="destructive"` plus explicit verb in the label (“Deactivate document”) rather than icon-only trash.
- **Confidence:** Confirmed

---

### ~~UI-016 — Tables lack accessible names; scroll regions are not keyboard-operable~~

- **Severity:** Medium
- **Category:** Accessibility
- **Location:**
  - [`packages/core-ui/src/components/ui/table.tsx`](../packages/core-ui/src/components/ui/table.tsx) lines 39–58 — `overflow-x-auto` wrapper with no `tabIndex`, `role="region"`, or name; `TableCaption` exported but **unused** in `apps/web`
  - ~53 table consumers in `apps/web`
  - `scope="col"` only in help/documentation tables, not data tables
  - `aria-sort` unused (except FeeMappingAdmin custom `aria-label` on sort buttons)
- **Issue:** Data tables have no `<caption>` / `aria-label`. Wide tables scroll horizontally via CSS only; keyboard users cannot focus the scroll container to arrow-scroll.
- **Impact:** Screen readers announce generic “table” without context. Keyboard users on narrow viewports cannot reach clipped columns.
- **Evidence:** Table primitive; zero TableCaption usages outside the primitive file; no pagination (UI-004).
- **Reproduction:** Narrow the viewport on UserList or FeeMappingAdmin; try to keyboard-scroll horizontally without pointer.
- **Recommended fix:** Add `TableCaption` (can be `sr-only`) or `aria-label` on each table. Make the scroll container a focusable region (`tabIndex={0}`, `role="region"`, `aria-label` including table name) when overflow is possible. Add `scope="col"` on header cells; adopt FeeMappingAdmin’s sortable-header pattern where sorting exists.
- **Confidence:** Confirmed

---

### ~~UI-017 — Charts and clinical visualizations lack non-visual alternatives~~

- **Severity:** Medium
- **Category:** Accessibility
- **Location:**
  - [`packages/core-ui/src/components/audiogram/audiogram-chart.tsx`](../packages/core-ui/src/components/audiogram/audiogram-chart.tsx) line 201 — `accessibilityLayer={false}`
  - [`packages/core-ui/src/components/charts/trend-line-chart.tsx`](../packages/core-ui/src/components/charts/trend-line-chart.tsx) — no `role="img"` / summary / table fallback; tooltips pointer-driven
  - Counter-example: [`bullseye-chart.tsx`](../packages/core-ui/src/components/bullseye/bullseye-chart.tsx) lines 79–85 — `role="img"` + `aria-label`
  - [`OrgNetworkGraph.tsx`](../packages/core-ui/src/components/org-network-graph/OrgNetworkGraph.tsx) lines 206–207 — `elementsSelectable={false}`, `nodesFocusable={false}` (table view is the fallback)
- **Issue:** Audiogram explicitly disables Recharts’ accessibility layer. Trend charts and most Recharts usages expose data only via hover tooltips. Org network graph disables keyboard focus on nodes (mitigated by table mode).
- **Impact:** Keyboard and screen-reader users cannot extract threshold/series values from primary clinical charts without a paired table.
- **Evidence:** Citations above. Bullseye pairs chart with `BullseyeMeasurementsTable` — the pattern to copy.
- **Reproduction:** Tab through a patient detail audiogram — no focusable data points; SR announces little beyond surrounding text.
- **Recommended fix:** Follow bullseye: `role="img"` + concise `aria-label`, plus a data table (visible or sr-only summary). Re-enable or replace audiogram `accessibilityLayer`. Ensure org-network default or documented path uses table mode for keyboard users.
- **Confidence:** Confirmed

---

### ~~UI-018 — Truncation without access to full values~~

- **Severity:** Medium
- **Category:** Visual Consistency
- **Location:**
  - [`UserList.tsx`](../apps/web/src/components/users/UserList.tsx) lines 390–395 — email `max-w-[200px] truncate` with no `title`/tooltip
  - Same file locations `line-clamp-2` without tooltip (lines 412–420)
  - Documents stager filename truncate; Archimedes scenario name; VCP unit names — similar gaps
  - Counter-examples: PaymentList line-item `title=`, LocationList hours `title=`
- **Issue:** Long emails and names are clipped with no hover/focus way to read the full string.
- **Impact:** Operators misidentify users when emails differ only past the truncation point.
- **Evidence:** UserList cell classes; absence of `title`/`Tooltip`.
- **Reproduction:** Create a user with a long email; view Users table at desktop width.
- **Recommended fix:** Add `title={fullValue}` or a Tooltip on truncated cells; ensure keyboard users can reach the full value (tooltip on focus).
- **Confidence:** Confirmed

---

### ~~UI-019 — Unbounded admin lists vs clinical cap asymmetry~~

- **Severity:** Medium
- **Category:** Performance
- **Location:** Org list, user list, location/vendor/contact operational lists — API/client fetch without page size; rendered with `.map` into full tables
- **Issue:** Opposite of UI-004: admin/operational lists can render hundreds of DOM rows with no virtualization (`react-window` / TanStack Virtual unused) and no pagination.
- **Impact:** Slow interaction and layout thrash on large tenants; keyboard tab order through enormous tables.
- **Evidence:** No limit params on org/user list hooks; zero virtualization dependencies in web app usage.
- **Reproduction:** Load Organizations or Users in an environment with large datasets; observe full table render.
- **Recommended fix:** Paginate or virtualize high-cardinality admin tables; share the Pagination primitive with clinical lists.
- **Correction (remediation):** The `Pagination` primitive applies to admin lists only (complete arrays, client-side pages). It cannot be shared with clinical CDR lists, which are forward-only cursor APIs (see UI-004). Server-side admin pagination needs API work and is out of scope; remediation adds client-side Pagination (page size 25).
- **Confidence:** High Confidence

---

### ~~UI-020 — Docs route heading order: `h2` before `h1`~~

- **Severity:** Low
- **Category:** Accessibility
- **Location:** [`apps/web/src/routes/admin/docs/[slug].tsx`](../apps/web/src/routes/admin/docs/[slug].tsx) — aside `h2` “Docs” (line 38) precedes article `h1` (line 98) in DOM order
- **Issue:** Heading levels skip/ invert document outline order.
- **Impact:** Screen-reader heading navigation presents “Docs” before the document title.
- **Evidence:** File structure as cited.
- **Reproduction:** Open any `/admin/docs/:slug`; inspect heading order.
- **Recommended fix:** Make the aside label a non-heading (styled `p`) or `h2` only after the article `h1`, or use `aria-labelledby` on the nav without an h2.
- **Confidence:** Confirmed

---

### ~~UI-021 — `ActionTabs` incomplete WAI-ARIA tabs pattern~~

- **Severity:** Low
- **Category:** Accessibility
- **Location:** [`packages/core-ui/src/components/ui/action-tabs.tsx`](../packages/core-ui/src/components/ui/action-tabs.tsx)
- **Issue:** Implements `role="tablist"` / `role="tab"` / `aria-selected` but omits `aria-controls`, tab/panel id wiring, roving `tabIndex`, and arrow-key navigation. Nested remove controls are very small (`p-0.5`).
- **Impact:** Keyboard users tab through every tab instead of arrows; AT may not associate panels.
- **Evidence:** ActionTab button implementation (lines 70–92).
- **Reproduction:** Use ActionTabs in a host view; Tab key visits each tab sequentially; no ArrowLeft/ArrowRight behavior.
- **Recommended fix:** Prefer Radix `Tabs` when possible (as the file comment advises). Otherwise add roving tabindex, arrow keys, and `aria-controls` / panel `role="tabpanel"`.
- **Confidence:** Confirmed

---

### ~~UI-022 — `MenubarTrigger` removes outline without a focus ring~~

- **Severity:** Low
- **Category:** Accessibility
- **Location:** [`packages/core-ui/src/components/ui/menubar.tsx`](../packages/core-ui/src/components/ui/menubar.tsx) lines 38–45 — `outline-hidden`, no `focus-visible:ring-*`
- **Issue:** Keyboard focus on menubar triggers may be invisible even after UI-001 is fixed for other primitives.
- **Impact:** Localized keyboard focus loss if/when Menubar is used in product UI.
- **Evidence:** Trigger className as cited.
- **Reproduction:** Render Menubar (ztheme or host); Tab to a trigger.
- **Recommended fix:** Add the standard focus pattern used by Button — now `focus-visible:outline-2 focus-visible:outline-ring` with an offset chosen for the control's density (see the UI-001 follow-up correction).
- **Confidence:** Confirmed

---

### ~~UI-023 — Empty / error state inconsistency; many errors lack retry~~

- **Severity:** Low
- **Category:** Visual Consistency
- **Location:**
  - Shared [`EmptyState`](../apps/web/src/components/common/EmptyState.tsx) used in ~16 list views
  - Clinical invoice/payment/line-item lists use plain `<p>` empty copy without filter-vs-empty distinction (PatientList does distinguish)
  - ~30+ query error views: `role="alert"` text only, no Retry; OrgList/AuthDomainList are positive counter-examples with refresh
- **Issue:** Empty and error UX varies by feature area; users often cannot recover from a failed fetch without a full page reload.
- **Impact:** Inconsistent product feel; failed loads feel terminal.
- **Evidence:** EmptyState import count; PracticeDocumentsView error block; PatientList empty-row logic.
- **Reproduction:** Force a network error on documents list — message only, no retry button.
- **Recommended fix:** Standardize on EmptyState + shared QueryError component with Retry calling `refetch()`. Distinguish “no data yet” from “no filter matches” everywhere filters exist.
- **Confidence:** Confirmed

---

### ~~UI-024 — Date, currency, and timezone formatting drift~~

- **Severity:** Low
- **Category:** Visual Consistency
- **Location:**
  - [`billingFormatters.ts`](../apps/web/src/components/clinicalReview/billingFormatters.ts) — `toLocaleDateString()` / `Intl.NumberFormat` USD cents
  - [`archimedes/format.ts`](../apps/web/src/components/archimedes/format.ts) — manual `'$' + toLocaleString()`, `fmt$k`
  - Clinical cards: `toLocaleString()` timestamps; PatientList DOB often raw API string
  - Trend charts: explicit `timeZone: 'UTC'`
  - `date-fns` is a core-ui dependency but unused in `apps/web`
- **Issue:** The same concepts render as locale default dates, full timestamps, UTC month labels, raw ISO-like DOBs, and mixed currency styles (`$1,234` vs `$1.2k` vs `Intl` currency).
- **Impact:** Operators compare figures across Archimedes/VCP/billing and misread scale or timezone; DOB display may confuse clinical staff.
- **Evidence:** Formatter modules as cited.
- **Reproduction:** Compare an invoice date formatting with a visit timestamp and a VCP trend axis label.
- **Recommended fix:** Centralize `formatDate`, `formatDateTime`, `formatUsd`, `formatUsdCompact` in a shared web util (or types package) with explicit timezone policy for clinical vs reporting data.
- **Correction (remediation):** Drift spanned seven date/currency patterns (locale short date, full timestamps, UTC month axes, raw ISO/DOB strings, Intl USD, manual `$`+`toLocaleString`, compact `$1.2M`/`$45k`) rather than four locations; questionnaire responses also rendered raw ISO. `date-fns` is unavailable to `apps/web` (core-ui dependency only, not re-exported). Remediation added Intl-based `@/lib/format` with an explicit timezone policy and migrated domain wrappers plus call sites onto it.
- **Confidence:** Confirmed

---

### ~~UI-025 — Action verb and domain terminology drift~~

- **Severity:** Low
- **Category:** Visual Consistency
- **Location:** Cross-cutting — deactivate vs remove vs delete; Save changes vs Create vs Add; organization vs practice vs org; clinic vs location
- **Issue:** Documents say “Remove” while many entities “Deactivate” and auth domains “Delete.” Nav uses “Organizations” / “Practices” while copy mixes “org” and “practice org.” Invoice tables label “Clinic” where elsewhere the entity is “location.”
- **Impact:** Training and support friction; destructive-action wording inconsistency compounds UI-015.
- **Evidence:** Document remove labels vs Deactivate\*Dialog components; clinic column vs location lists.
- **Reproduction:** Compare Users deactivate dialog copy with Documents remove button and Auth Domain delete dialog.
- **Recommended fix:** Publish a short copy table (Deactivate = soft-delete entity; Remove = detach association; Delete = hard delete) and align UI strings. Prefer “location” unless “clinic” is a deliberate billing term — then document it.
- **Correction (remediation):** Delete / Remove / Deactivate was already a principled system in the UI; no broad rename pass. Real defects were Save/Create/Add pending-label overlap (e.g. idle “Add” with pending “Saving…”) and domain-noun drift (invoice “Clinic” columns → “Location”; location-list “Clinic” → “Clinic type”). Documented in `@/lib/actionVerbs`.
- **Confidence:** High Confidence

---

### ~~UI-026 — `--subtle-foreground` dead token below AA~~

- **Severity:** Low
- **Category:** Visual Consistency
- **Location:** [`globals.css`](../packages/core-ui/src/styles/globals.css) lines 205–207 — `#b4b2a9` at **2.02:1** on background; referenced in ztheme swatches only
- **Issue:** Token is documented for placeholders/captions but unused in components (placeholders use muted-foreground). Values fail AA badly.
- **Impact:** Low today (unused); high if adopted without fixing contrast.
- **Evidence:** Grep shows no production TSX usage outside ztheme color page.
- **Reproduction:** View token on Colors page in ztheme; contrast-check against background.
- **Recommended fix:** Either delete the token or redefine it to ≥4.5:1 before any adoption. Do not point placeholders at it until fixed.
- **Confidence:** Confirmed

---

### ~~UI-027 — `.text-caption` at 9px~~

- **Severity:** Low
- **Category:** Accessibility
- **Location:** [`globals.css`](../packages/core-ui/src/styles/globals.css) lines 439–441 — `text-[0.5625rem]` (9px) uppercase
- **Issue:** Caption utility is below common readability minimums; combined with muted color it will fail both size and contrast expectations.
- **Impact:** Metadata using this utility is hard to read for many users; zoom helps only partially when layout clips.
- **Evidence:** Utility definition.
- **Reproduction:** Apply `text-caption` in ztheme or host; measure computed font-size.
- **Recommended fix:** Raise to at least 12px (0.75rem) and ensure caption color meets AA against its background.
- **Confidence:** Confirmed

---

### ~~UI-028 — Mobile first-paint sidebar flash (`useIsMobile` defaults false)~~

- **Severity:** Low
- **Category:** Visual Consistency
- **Location:** [`packages/core-ui/src/hooks/use-mobile.ts`](../packages/core-ui/src/hooks/use-mobile.ts) — initial state `undefined` → `!!undefined === false` until `useEffect`
- **Issue:** On narrow viewports, first paint may briefly use desktop sidebar layout before switching to the mobile sheet.
- **Impact:** Layout flash / CLS-like jank on mobile load.
- **Evidence:** Hook implementation.
- **Reproduction:** Throttle CPU; load app on a phone-width viewport; watch for desktop sidebar flash.
- **Recommended fix:** Default conservatively, use `matchMedia` in an initializer, or CSS-first responsive sidebar that does not depend on JS for the first paint.
- **Confidence:** High Confidence

---

### ~~UI-029 — ReportingHoursAdmin Save lacks pending disable (double-submit gap)~~

- **Severity:** Low
- **Category:** Reliability
- **Location:** [`apps/web/src/components/reporting/ReportingHoursAdmin.tsx`](../apps/web/src/components/reporting/ReportingHoursAdmin.tsx) — Save path around create assignment
- **Issue:** Most RHF submit buttons correctly disable while pending (aligns with security audit AUDIT-027). This admin dialog Save path does not disable on `isPending`.
- **Impact:** Double-create of provider assignments under laggy networks.
- **Evidence:** Dialog Save button not bound to mutation pending flag (see recon + file review).
- **Reproduction:** Throttle network; double-click Save on Add provider assignment.
- **Recommended fix:** `disabled={createAssignment.isPending}` and pending label; keep AlertDialog/DialogDescription fixes from UI-014.
- **Confidence:** High Confidence

---

### ~~UI-030 — ztheme showcase omits 13 core-ui primitives~~

- **Severity:** Informational
- **Category:** Visual Consistency
- **Location:** [`apps/ztheme/src/showcase/sections/`](../apps/ztheme/src/showcase/sections) vs [`packages/core-ui/src/components/ui/`](../packages/core-ui/src/components/ui) (56 primitives)
- **Issue:** ztheme imports ~43 of 56 UI primitives. Missing from showcase imports: `calendar`, `collapsible`, `combobox`, `command`, `context-menu`, `formatted-editable-value`, `input-otp`, `item`, `labeled-slider`, `menubar`, `resizable`, `sidebar`, `toggle`.
- **Impact:** Designers/engineers cannot visually QA those primitives in the brand gallery; regressions (e.g. Menubar focus — UI-022) are easier to miss. Per product convention, new/changed core-ui components should appear in ztheme.
- **Evidence:** Set difference of primitive filenames vs ztheme `components/ui/*` imports.
- **Reproduction:** Compare `packages/core-ui/src/components/ui/*.tsx` list to ztheme imports.
- **Recommended fix:** Add showcase sections (or extend existing ones) for the missing primitives, especially `sidebar`, `combobox`, `input-otp`, `menubar`, and `formatted-editable-value`.
- **Confidence:** Confirmed

---

### UI-031 — Positive: in-repo patterns to reuse

- **Severity:** Informational
- **Category:** Accessibility
- **Location:** Multiple
- **Issue:** Not a defect — recorded so remediation cites working code rather than inventing new patterns.
- **Impact:** n/a
- **Evidence / good patterns:**
  - Bullseye chart: `role="img"` + `aria-label` + measurements table
  - OrgList / AuthDomainList: clickable rows with `tabIndex={0}`, `role="link"`, Enter/Space
  - FeeMappingAdmin: sortable headers as buttons with descriptive `aria-label`
  - Spinner: `role="status"` + `aria-label="Loading"`
  - Dialog/Sheet close: sr-only “Close”
  - PatientList: filter-aware empty messages
  - AddUserForm: RHF + FieldLabel `htmlFor` + FieldError + `autoComplete="email"`
  - AuthInitiatePage: `autoComplete` email / one-time-code + `required`
  - Breadcrumb / Pagination primitives: correct `aria-current` usage (needs adoption in sidebar/lists)
- **Reproduction:** n/a
- **Recommended fix:** Treat these as the default templates in a short UI accessibility checklist for PRs.
- **Confidence:** Confirmed

---

### UI-032 — Overlap with security audit (Markdown XSS / double-submit)

- **Severity:** Informational
- **Category:** Security
- **Location:** See [docs/audit.md](./audit.md) AUDIT-021, AUDIT-027
- **Issue:** Operator docs Markdown/Mermaid XSS surface and double-submit hygiene were covered in the security audit. This UI audit additionally notes Mermaid SVG injection via `dangerouslySetInnerHTML` under `securityLevel: 'strict'` in core-ui markdown, and the ReportingHoursAdmin pending-disable gap (UI-029) as a residual double-submit exception.
- **Impact:** Deferred to security remediation track for XSS; UI-029 for the remaining double-submit hole.
- **Evidence:** Security audit findings; core-ui `mermaid.tsx`.
- **Reproduction:** See AUDIT-021 / AUDIT-027.
- **Recommended fix:** Do not duplicate remediation here; ensure UI PRs do not regress AlertDialog/pending-disable patterns.
- **Confidence:** Confirmed

---

## Systemic themes

1. **Affordances exist; wiring does not.** The design system already contains FieldError alerts, aria-invalid styles, TableCaption, Pagination, Spinner announcements, and labeled SidebarTrigger. Product code underuses them. Fixing process (lint rules, PR checklist, ztheme coverage) matters as much as token tweaks.

2. **Brand gold fights accessibility on light surfaces.** Golden Treasure is excellent on Nightfall (sidebar, wordmark accents) and fails as a focus ring and as text on warm/white backgrounds. Keep gold for dark chrome; use Nightfall family for focus and body-secondary text on light surfaces.

3. **Wayfinding is an emergent failure.** Title, breadcrumb, skip link, focus management, and `aria-current` each look minor alone; together they leave keyboard and SR users without page identity after SPA navigation — worse on mobile.

4. **Data volume policies are inverted.** Clinical PHI lists hide rows past 50 with no pager; admin lists can render unbounded. Both need an explicit pagination/virtualization strategy.

5. **Forms have a gold standard and many silver/bronze copies.** AddUserForm + `notifyFormErrors` is the template; LocationForm address blocks, workflows create, and Select-heavy operational forms diverge on labels, errors, and autocomplete.

6. **Clinical visualization accessibility is uneven.** Bullseye shows the right pattern; audiogram and Recharts trend charts do not. Prefer “chart + table” as a platform rule for clinical graphics.

---

## Priority remediation roadmap

| Priority | IDs                            | Theme                                                      |
| -------- | ------------------------------ | ---------------------------------------------------------- |
| P0       | UI-001, UI-002, UI-007         | Token contrast + focus ring on light surfaces              |
| P0       | UI-003, UI-012, UI-013         | Form labeling, invalid association, autocomplete/required  |
| P0       | UI-004                         | Clinical list pagination / truncation disclosure           |
| P1       | UI-005, UI-008, UI-010         | Wayfinding: skip link, landmarks, titles, auth main/h1     |
| P1       | UI-006, UI-009                 | Reduced motion + announced loading                         |
| P1       | UI-014, UI-015, UI-029         | Dialog descriptions, destructive confirm, double-submit    |
| P2       | UI-016, UI-017, UI-018, UI-019 | Tables, charts, truncation, admin list virtualization      |
| P2       | UI-011, UI-020–028, UI-030     | Targets, headings, ActionTabs/Menubar, copy/format, ztheme |

---

## What looked healthy

- Authenticated shell exposes exactly one `<main>` via `SidebarInset`.
- Leaf sidebar items are real React Router `<Link>`s (not clickable divs).
- Sidebar active styling uses background + weight + color (not color alone), even though `aria-current` is missing.
- Denial gates (`RequireFeatureLayout`, `AdminGate`) render a real `h1` “Access denied” rather than a blank screen.
- Dialog/Sheet primitives include sr-only Close labels; no hand-rolled `fixed inset-0` modals found in `apps/web`.
- Impersonation banner uses `role="status"`.
- RHF forms generally disable submit while pending (AUDIT-027); AuthInitiatePage autocomplete/required is solid.
- Org network offers a table fallback mode; Bullseye chart is a strong a11y counter-example.
- Brand badge gold-on-night includes an explicit AA comment in `badge.tsx`.

---

## Appendix: contrast matrix (computed)

Ratios from OKLCH→sRGB conversion validated against `globals.css` hex comments. Thresholds: **4.5:1** body text, **3:1** non-text UI / focus.

| Pair                                   | Ratio | Pass?                     |
| -------------------------------------- | ----- | ------------------------- |
| Light foreground on background         | 11.51 | Yes                       |
| Light muted-foreground on background   | 2.98  | **No**                    |
| Light muted-foreground on card         | 3.14  | **No**                    |
| Light subtle-foreground on background  | 2.02  | **No**                    |
| Light accent-foreground on accent tint | 3.53  | **No**                    |
| Light ring (full) on background        | 1.59  | **No** (need 3)           |
| Light ring/50 blend on background      | ≈1.27 | **No** (need 3)           |
| Light input border on card             | 1.74  | **No** (need 3)           |
| Light border on background             | 1.20  | **No** (need 3)           |
| White on warning solid                 | ≈3.18 | **No** (need 4.5 if text) |
| Sidebar mist on Nightfall              | 7.81  | Yes                       |
| Sidebar gold label on gold             | 7.23  | Yes                       |
| Dark foreground on background          | 10.22 | Yes                       |
| Dark muted-foreground on background    | 3.86  | **No**                    |
| Dark muted-foreground on card          | 3.30  | **No**                    |
| Dark destructive on background         | 3.61  | **No**                    |
| Dark success on background             | 3.96  | **No**                    |

---

## Appendix: scope and limitations

- No axe-core, Playwright, or VoiceOver scripted run was performed; SR behavior notes are inferred from DOM semantics.
- Visual zoom / 200% reflow and full mobile device lab testing were not performed (responsive issues flagged from breakpoints and `useIsMobile` code).
- `apps/ztheme` was checked for primitive coverage only, not audited as an end-user product.
- Nothing under `_sandbox/` was read or referenced.
- Contrast math uses sRGB relative luminance on gamut-mapped OKLCH; browser rendering differences are expected to be negligible for these failures (margins are large).
