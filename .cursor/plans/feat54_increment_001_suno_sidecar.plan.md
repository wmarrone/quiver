---
name: FEAT-54 Increment-001 Suno sidecar spike
overview: "Plan only. New app at apps/sidecar (Mark lock). Observe-only. Bob B1–B6 and Blackhat H1–H7 (Ask A selectedClinic, Ask B MAIN stub, Ask C fetch denied) are hard Done-when. Empty permissions, origin lock, no api-client, off deploy-test / root pnpm dev."
todos:
  - id: path-and-ci
    content: "Create apps/sidecar (folder name sidecar, package @quiver/sidecar). It matches apps/* — must ship lint, typecheck, build, and test scripts that pass on ci-pr turbo. Do not break api/web/care/apex. Do not add api-client, Quiver OAuth, or overlay. Do not add sidecar to root pnpm dev or deploy-test."
    status: pending
  - id: mv3-manifest
    content: "MV3: empty permissions; content_scripts matches https://app.suno.tech/* only; all_frames false; never match_about_blank; no MAIN world. No fetch/XHR/WebSocket/EventSource to any origin including app.suno.tech."
    status: pending
  - id: classify-seams
    content: "Named contracts: SessionSignals = { loginChromeVisible, appChromeVisible } booleans only; IdentitySignals = optional staff/practice strings already in chrome. classify never takes Element/Document/chrome. Content-script adapter must not read input .value (password/OTP/any input) to decide those booleans."
    status: pending
  - id: sidecar-panel
    content: "In-tab floating panel via mountSpikePanel: named host id constant; all CSS in open shadow; no .focus(); no inputs on the login fixture; no second host on update. SPIKE / not-for-PHI-sharing banner on every state including loading and error."
    status: pending
  - id: live-fingerprint-pass
    content: "Mark-locked pathnames: /scheduling → scheduler; /patients/{digits}/appointments/{digits} → visit_detail; /patients/{digits} → patient_detail; /patients list → other. Identity not_observed. Synthetic names/emails only. Observe-only."
    status: pending
  - id: corporate-readme
    content: "Unpacked-install README (Chrome first, Edge notes) plus the Blackhat permission-justification table. Live verification is navigate + read panel only — never create/edit appointments, patients, visits, or notes. Note chrome.sidePanel as an optional later path. Corporate allowlist note only — no Web Store."
    status: pending
  - id: done-when-tests
    content: "B1–B6 plus H3 PHI non-echo. H5: no MAIN world. Mark observe-only: no click/fill/submit. Paste local pnpm test; red = not done. git grep bans fetch/XHR/WebSocket/EventSource, api-client, match_about_blank, Partner API hostname."
    status: pending
isProject: false
---

# FEAT-54 Increment-001 — Suno sidecar spike (plan only)

**This file is the increment.** It is not a product spec for later FEAT-54 slices. Ford sends this to Bob (craft) and Blackhat (permissions / PHI) before any build follow-up. Mark merges. Do not merge to `master` from this branch.

**Locked by Mark**

| Item | Value |
| --- | --- |
| Branch | `suno-sidecar-spike` (this branch; create from `origin/master` only) |
| Suno origin | `https://app.suno.tech` |
| Login URL | `https://app.suno.tech/login` |
| Hosts | **Never invent** other Suno hosts. Not `prod.suno.tech` (Partner API). Not `*.suno.tech`. Not a staging guess. |
| Visible sidecar | **In-tab floating panel** injected by the content script on `app.suno.tech`, next to the EHR UI. Not Chrome’s `sidePanel` / extension pane as the primary spike UI. |
| App path | **`apps/sidecar/`** (folder name `sidecar`). Mark lock. Overrides the old `extensions/suno-sidecar` proposal. |
| Observe-only | **Hard.** Read-only chrome observer. No network, no Quiver writes, no forms that mutate Suno, no POST/PUT/PATCH/DELETE of any kind. Do not click buttons, fill scheduling/patient fields, or autosubmit in the EHR. Live verification is **navigate + read the panel only** — never create/edit appointments, patients, visits, or notes. |

**Bob craft-passed @ `7358c61e` with send-backs.** The block below is **Done-when / builder law**, not advice. An implementation PR that treats any row as optional is not done.

### Bob send-backs — hard builder constraints

| # | Constraint | Done-when |
| --- | --- | --- |
| B1 | **Named signal contracts.** `SessionSignals = { loginChromeVisible, appChromeVisible }` (booleans only). `IdentitySignals` = optional staff / practice strings already visible in page chrome. `classifyOrigin`, `classifySession`, `classifyPage`, and `extractIdentity` **MUST NOT** take `Element`, `Document`, or any `chrome.*` API. | Types are those shapes. A classify function whose signature accepts a DOM node or `chrome` fails review. Content script maps DOM → these structs; classify stays data-in. |
| B2 | **`mountSpikePanel` host rules.** Exported **named host id constant**. All panel CSS lives **inside the open shadow**. **No** `.focus()`. **No** `<input>` / `<textarea>` / `<select>` in the panel on the login fixture. Update **MUST NOT** create a second host. | Tests assert the constant id, `host.shadowRoot` contains every stylesheet / style tag, `querySelectorAll('input, textarea, select').length === 0` on the login fixture, no `.focus()` in `panel.ts`, host count is 1 after remount/update. |
| B3 | **Page class (Mark-locked live pathnames).** Order: (1) `/login` → `login`; (2) `/scheduling` or `/scheduling/…` → `scheduler`; (3) `/patients/{digits}/appointments/{digits}` → `visit_detail`; (4) `/patients/{digits}` → `patient_detail`; (5) `/patients` list and other in-origin → `other`. Match appointments **before** bare patient id. Digits only. | `classifyPage('/patients/2540263/')` is `patient_detail`. `classifyPage('/patients/2541797/appointments/10217020')` is `visit_detail`. `/patients` list is `other`. `/scheduling` is `scheduler`. Non-digit slugs stay `other`. |
| B4 | **SPA nav.** Content script **owns** observation (`navigation` / `popstate` / equivalent). `classifyPage` / `classifyOrigin` stay **pure URL-in**. | A test (jsdom + stubbed pathname change, or a small observer helper fed a new URL string) shows the panel fields update and **host count stays 1**. Classify is not called with a Document. |
| B5 | **Loading and error states.** Panel has explicit `loading` and `error` renders. Banner stays present on both. | Tests mount those states and assert SPIKE / not-for-PHI-sharing banner text is still in the shadow. |
| B6 | **Local Vitest paste.** Implementation PR **MUST paste** the `pnpm test` output from `apps/sidecar` (or `pnpm --filter @quiver/sidecar test`). Red local = **not done**. ci-pr turbo will also run this `test` script because the package is under `apps/*` — both must be green. | Missing paste, or a red paste, fails Done-when. Red ci-pr `test` on `@quiver/sidecar` fails Done-when. |

**Blackhat re-pass @ `a857475b` is conditional.** Path `apps/sidecar` is OK. Closed shadow was withdrawn — **keep Bob open shadow (B2)**. After Mark’s users-me fingerprint, Blackhat **locked H5**: identity path A (isolated DOM/URL); MAIN-world B **CLOSED**. The rows below are **Done-when / git-grep / permission-table law**.

### Blackhat send-backs — hard builder constraints

| # | Constraint | Done-when |
| --- | --- | --- |
| H1 | **No network I/O at all**, including to `app.suno.tech`. No `fetch`, `XMLHttpRequest` / `XHR`, `WebSocket`, or `EventSource` to **any** origin. Observer only. | `git grep` over `apps/sidecar` finds none of: `fetch(`, `XMLHttpRequest`, `WebSocket`, `EventSource`. A hit fails Done-when (comments that mention the ban are not a substitute for a clean tree — do not write those identifiers in source). |
| H2 | **`content_scripts.all_frames`: `false`** (explicit). **Never** `match_about_blank`. Top frame of `app.suno.tech` only. | Manifest has `all_frames: false`. `git grep` over `apps/sidecar` finds no `match_about_blank`. Permission table has a row that states why (below). |
| H3 | **PHI non-echo.** A Vitest fixture document that contains a synthetic patient name, DOB, and note **MUST NOT** leak those strings into the panel `textContent`. | Test would fail if the adapter or `mountSpikePanel` copies chart text. Assert `shadowRoot.textContent` excludes those three fixture strings. |
| H4 | **Session adapter never reads input values.** Mapping DOM → `SessionSignals` **MUST NOT** read `input.value` / `.value` on password, OTP, or **any** input to decide `loginChromeVisible` / `appChromeVisible`. Presence of chrome only (URL + visible landmarks). | Adapter source has no `.value` read. A fixture with password/OTP values still classifies from presence flags only; those values never appear in signals or panel text. |
| H5 | **Identity path A only (DOM/URL).** Isolated-world visible chrome. Unchanged for DOM scrape. | No chart/list scrape. |
| H6 | **Ask A (2026-09-16).** Isolated world may `getItem('selectedClinic')` **only** via a named helper. No key iteration. Allow practice.id, optional clinic id, clinic/practice name/label. Ban tokens/EIN/NPI/address/phone/email/billing in that object; no raw JSON dump. | Named helper is the only `localStorage` mention in `src/`. Dirty fixture extras do not appear in mapper output or panel. |
| H7 | **Ask B (2026-09-16).** Static MAIN `content_scripts` entry, `all_frames: false`, **no** `scripting` permission. Read already-loaded in-memory staff profile only. `postMessage` + `event.origin === https://app.suno.tech`. Allow staff id, email, optional display, practice id/name. Ban tokens, role/groups dumps, default-clinic secrets, `JSON.stringify(me)`. **Ask C fetch DENIED.** If the cache path is unknown, stub empty — do not walk `window` keys. If MAIN required a new permission, stop. | `permissions` stays `[]`. No Partner API hostname / vendor-secret / network constructor in `apps/sidecar`. Banned-field fixture stripped. Cache locator documented as a live-pass gap. |

**Already accepted (do not reopen):** empty `permissions`; origin lock `https://app.suno.tech`; **open** shadow (B2; closed shadow withdrawn); **local esbuild IIFE** for `dist/content.js` + `dist/main.js`; no root bundler; no ADR; **Ask A selectedClinic + Ask B MAIN stub (H6/H7)**; **Ask C fetch DENIED**; **observe-only (Mark)** — no writes, no EHR clicks/fills/submit; no patient ehr id in the panel; no persist; keep off `deploy-test.yml` and root `pnpm dev`; no `api-client`.

**Obsolete:** any “graduate later into `apps/`” language. Mark already put it at `apps/sidecar`.

**Increment-001 is a local observer.** It classifies the page the clinician already has open and shows that classification in a **visible in-tab** debug sidecar. It is not a Quiver client. **Mark lock:** this slice must not accidentally change data. Continue only classify / adapter selector work. Live verification is navigate + read the panel — never create or edit appointments, patients, visits, or notes.

The [`AGENTS.md`](../../AGENTS.md) done bar (types → route → `api-client` → UI → `updocs` → PHI audit) does **not** apply: there is no Quiver resource, guard, slug, or operator-doc page in this increment. [`docs/dev/engineering-standards.md`](../../docs/dev/engineering-standards.md) **R10** still applies to the classifier and the panel-mount helper. Identity / PHI hard lines in `AGENTS.md` still apply to anything the panel displays or stores.

```mermaid
flowchart LR
  sunoPage["app.suno.tech tab"]
  content["Content script: observe SPA + map DOM to structs"]
  classify["Pure classify: URL + SessionSignals + IdentitySignals"]
  panel["mountSpikePanel + SPIKE banner"]

  sunoPage --> content
  content --> classify
  classify --> panel
  panel --> sunoPage
```

The last arrow is a host node the content script attaches **beside** Suno chrome (Shadow DOM), not a Quiver paint-over of the chart. No arrow leaves the browser toward Quiver. No arrow reads `document.cookie`, password fields, or MFA widgets.

**Chrome `sidePanel` is not Increment-001.** Document it in the README as an optional later path if a browser-chrome pane is wanted after the spike. Do not declare `sidePanel` now.

---

## 1. What this increment is, and is not

### In scope

- New app at **`apps/sidecar/`** (`@quiver/sidecar`). Workspace/turbo member. `lint` / `typecheck` / `build` / `test` pass on ci-pr without breaking api/web/care/apex.
- Chromium Manifest V3 extension, **Chrome first**, Edge notes in the README.
- Detect that the active tab origin is exactly `https://app.suno.tech`.
- Classify **signed-in vs signed-out** without stealing cookies, passwords, or MFA.
- **Best-effort** staff identity and practice name from **isolated-world visible DOM + URL only (H5 path A)**. Absence is a valid result (`not_observed`). Page-memory / MAIN-world reads are path B and stay **CLOSED**.
- Page classes from Mark-locked pathnames: **login**, **scheduler**, **visit_detail** (`/patients/{digits}/appointments/{digits}`), **patient_detail** (`/patients/{digits}`), **other** (list `/patients`, `/home`, `/medical-scribes`). Digits only. Never a guessed product name.
- **Visible sidecar (Mark lock):** an in-tab floating panel injected by the content script on `app.suno.tech`, sitting next to the EHR UI, with a permanent **SPIKE / not-for-PHI-sharing** banner.
- Corporate **Load unpacked** README, Edge notes, and a permission-justification table for Blackhat.
- Seams and Done-when tests that prove panel state **without** the Quiver API and without CI talking to Suno.

### Out of scope (will not touch)

| Forbidden | Why it is out |
| --- | --- |
| Quiver OAuth / Cognito / `packages/api-client` | Increment-001 is not a Quiver client. [`planning/context/system-architecture.md`](../../planning/context/system-architecture.md) “Chrome extension = client of the same REST API” is a later increment. |
| Product overlay | Quiver workflow chrome, chart actions, or PHI-reconcile UI painted over Suno. The spike floating panel is a debug sidecar with a SPIKE banner, not that product. |
| Chrome `sidePanel` / extension pane as the spike UI | Mark locked a **visible in-tab** sidecar. `sidePanel` is an optional later path only. Do not declare the permission in Increment-001. |
| Quiver PHI calls | No network to Quiver. No CDR, Bullseye, clinical-review, or harvest routes. |
| **Any network I/O** (`fetch`, XHR, `WebSocket`, `EventSource`) | **H1.** Includes calls to `app.suno.tech`. Origin lock is for the content script, not a fetch grant. |
| Chrome Web Store / Edge Add-ons | Corporate unpacked only. |
| `apps/api`, `apps/web`, `apps/care`, `apps/apex`, `apps/ztheme`, `packages/*` | Do not edit existing apps or shared packages. Sidecar is a **new** app only. |
| Quiver OAuth / `api-client` / product overlay **because** the folder is under `apps/` | Living next to web/care does not make this a Quiver client. Increment-001 stays a local observer. |
| Root `pnpm dev` concurrently list, `deploy-test.yml` | Sidecar is not a CloudFront/ECS surface. Do not start it with `pnpm dev`. Do not deploy it. |
| Suno Partner API (`https://prod.suno.tech`) | Different host. Already used server-side by CDR harvest. The extension must not call it. |
| `chrome.cookies`, `webRequest`, `debugger`, `identity`, `clipboardRead` / `clipboardWrite`, `nativeMessaging`, `<all_urls>` | Attack-surface hard no. |
| `chrome.storage` of page contents, patient names, DOB, notes, or raw HTML | No persistence of PHI. Panel state is ephemeral. |
| Reading `document.cookie`, password/OTP/**any input `.value`** | **H4.** Session flags come from URL + visible chrome presence, never field values. |
| Invented Suno hosts or scheduler paths | Discover on a live session or leave `unknown`. |
| Operator-docs / `pnpm updocs` | `.cursor/plans` and this spike README are repo-only. Do not link them from a manifest page. |
| ADR in `docs/adr/` | Spike. Write an ADR when a later increment becomes a Quiver client, persists anything, or adopts `sidePanel`. R0.5 is recorded in the decision ledger below. |

---

## 2. Where the code lives

**Locked path: `apps/sidecar/`** (folder name `sidecar`). Package name `@quiver/sidecar`.

Mark overrode the `extensions/suno-sidecar` proposal. There is no graduation step. The spike **is** a new app.

[`pnpm-workspace.yaml`](../../pnpm-workspace.yaml) already globs `apps/*`. This folder **will** be a workspace package. [`ci-pr.yml`](../../.github/workflows/ci-pr.yml) runs `pnpm lint`, `pnpm typecheck`, `pnpm build`, and `pnpm test` via turbo across that workspace. [`deploy-test.yml`](../../.github/workflows/deploy-test.yml) builds API + web + Care/Apex on push to `master` — **do not add sidecar there**. [`eslint.config.mjs`](../../eslint.config.mjs) scopes React rules to `apps/web`, `apps/ztheme`, and `packages/core-ui` only — **do not add `apps/sidecar` to that React list** (vanilla TS/DOM).

Living under `apps/` does **not** make this a Quiver client. Do not add `@quiver/api-client`, `@quiver/types`, `@quiver/core-ui`, Cognito, or an overlay because neighbors have them.

### ci-pr must stay green (hard)

`apps/sidecar/package.json` **MUST** declare these scripts, and each **MUST** pass when turbo runs it. Missing scripts are not a filter: care/apex omit `test` and turbo skips them, but Mark requires Increment-001 to participate. Prefer **passing scripts** over editing `ci-pr.yml`.

| Script | Required command shape | Pass condition |
| --- | --- | --- |
| `lint` | `eslint .` | Clean under the repo `baseConfig`. No React eslint block. |
| `typecheck` | `tsc --noEmit` | Clean. `turbo.json` `typecheck` depends on `^build`; sidecar has **no** workspace product deps, so `^build` is a no-op. |
| `build` | Local `esbuild` IIFE (`node esbuild.config.mjs`) | Writes a **single** classic `dist/content.js` (sync/panel/adapter/classify inlined, no top-level `import`/`export`). Chrome Load unpacked treated `type: module` as classic and threw `Cannot use import statement outside a module`. Manifest points at that one file and omits `type: module`. |
| `test` | `vitest run` | B1–B5 tests green. This is also what B6 pastes. |

Do **not** break `@quiver/api`, `@quiver/web`, `@quiver/care`, `@quiver/apex`:

- Do not change their `package.json`, sources, or scripts.
- Do not add sidecar to the root `package.json` `dev` concurrently list (`api,web,care,apex,ztheme`).
- Do not change `pnpm-workspace.yaml` (the glob already matches).
- Do not change `turbo.json` or `.github/workflows/ci-pr.yml` unless a script truly cannot pass — then a **documented** turbo `--filter` that excludes sidecar must be written in the implementation PR and must not fail the job. Default is: no workflow edit.
- Do not change `deploy-test.yml`.
- New devDependencies only: `typescript`, `eslint`, `vitest`, `jsdom` (if needed), `@quiver/eslint-config`, `@quiver/tsconfig` — **same versions** as `apps/web` / the workspace — plus **local `esbuild`** (`^0.25.0`, same specifier as `packages/cognito-email-otp-lambda`) after Chrome refused ESM content scripts. Do not add esbuild to the root workspace. Update `pnpm-lock.yaml` so `pnpm install --frozen-lockfile` still passes. No new product libraries.

If a staged `.ts` file hits root `lint-staged`, it must satisfy `baseConfig`.

### Proposed tree (implementation follow-up only; **do not create these files in the plan PR**)

```text
apps/sidecar/
  README.md                 # unpacked install, Edge notes, permission table
  package.json              # @quiver/sidecar; lint/typecheck/build/test
  esbuild.config.mjs        # IIFE bundle → dist/content.js (Chrome refused ESM content script)
  manifest.json             # MV3, origin-locked; no sidePanel; no type:module
  tsconfig.json
  vitest.config.ts
  src/
    content.ts              # isolated-world observer + panel mount
    classify.ts             # URL + named signal structs only — no Element/Document/chrome
    panel.ts                # mountSpikePanel: named host id, open shadow, no focus/inputs
    types.ts                # SessionSignals, IdentitySignals, page/session unions
  tests/
    classify.test.ts
    panel.test.ts           # banner, loading, error, host-count, login fixture
    fixtures/               # synthetic HTML + URLs; fake ids; hypothesis = unconfirmed (R9.9)
```

No `side_panel` HTML page. No `background` service worker unless a later path needs one. Increment-001 can be content-script-only.

---

## 3. MV3 shape (Chrome first)

### Manifest locks

- `manifest_version`: 3
- `host_permissions`: `["https://app.suno.tech/*"]` only
- `content_scripts[0].matches`: `["https://app.suno.tech/*"]` only
- `content_scripts[0].all_frames`: **`false`** (explicit — **H2**)
- `content_scripts[0].match_about_blank`: **omit / never true** (**H2**)
- `content_scripts[0].run_at`: `document_idle` (rendered chrome, not a blank shell)
- `content_scripts[0].js`: `["dist/content.js"]` only (one classic IIFE). **Omit** `type: module` — Chrome Load unpacked still parsed the ESM emit as a classic script (`Cannot use import statement outside a module`).
- `content_scripts[0].world`: **ISOLATED** only. **H5:** MAIN-world (B) is **CLOSED**. Do not add `world: "MAIN"`.
- `permissions`: **omit** (empty). The floating panel does not need `sidePanel`, `tabs`, or `scripting`.
- Do **not** declare `side_panel`, `action` popup, or a service worker in this increment.
- Do **not** declare `optional_host_permissions` for other hosts
- Do **not** declare `cookies`, `storage`, `tabs`, `scripting`, `webRequest`, `identity`, `debugger`, clipboard, or `nativeMessaging`

A static `content_scripts` match is enough to read the Suno tab and inject the host node. The generic “panel needs `tabs` + `scripting` + `<all_urls>`” pattern is for extensions that inject on demand from browser chrome. We do not do that. Declaring `tabs` would expose URLs of unrelated tabs. Declaring `scripting` would allow arbitrary inject. Declaring `sidePanel` would add a permission for a UI we are not shipping. All three are refused in Increment-001.

The classifier re-checks origin so tests do not depend on Chrome. The content-script match is the install-time gate; `classifyOrigin` is the logic gate.

### Visible sidecar is the in-tab floating panel (Mark lock)

The Increment-001 UI is a **content-script-injected floating panel** on `https://app.suno.tech`, next to the EHR UI, so a reviewer can see classification **in the same tab** as Suno.

**`mountSpikePanel` (B2 — hard):**

- Exported **named host id constant** (one string, used by mount and by tests). Attach to `document.documentElement` or `body` — not Suno’s React root if a live pass shows that wipes the host.
- **Open Shadow DOM.** Every stylesheet / `<style>` for the panel **MUST** live inside that shadow. No page-level CSS for the spike.
- **No `.focus()`** in panel code. **No** `<input>`, `<textarea>`, or `<select>` in the panel on the login fixture (the panel must not compete with Suno’s password/MFA fields).
- Call `mountSpikePanel` again (SPA update or script re-run) → **same host**, count stays 1.
- Dock **next to** the EHR (default hypothesis: right-edge rail, modest width). Not a modal. Not a full-viewport wash. Not covering the login form, password field, or MFA widgets.
- Collapse / dismiss on the host is allowed; the SPIKE / not-for-PHI-sharing banner stays visible whenever the panel is open, including **loading** and **error** (B5).

This is a **debug sidecar**, not a product overlay. Product overlay (Quiver actions on the chart, PHI reconcile, branded EHR chrome) stays out of scope.

### Chrome `sidePanel` — optional later path

Document in the README, do not build:

- `chrome.sidePanel` (Chrome / Edge 114+) is a browser-chrome pane beside the tab. It does not mutate Suno DOM. It is also easy to miss during a spike review, which is why Mark locked the in-tab panel.
- A later increment may add `permissions: ["sidePanel"]` and an extension page that renders the **same** `{ originOk, session, page, identity }` model. That is a second surface, not a replacement for the visible sidecar unless Mark re-locks.
- Do not implement `sidePanel` as a silent fallback in Increment-001.

### Session class, without stealing the session

Never: `document.cookie`, `chrome.cookies`, password `input` values, OTP/MFA field values, **any input `.value`**, network I/O (**H1**), or token storage.

`classifySession(url, signals: SessionSignals)` only. `SessionSignals` is **exactly** `{ loginChromeVisible: boolean, appChromeVisible: boolean }` (B1). The content script, not classify, decides those booleans from the live DOM.

**H4 (adapter one-liner):** the content-script mapping to `SessionSignals` **MUST NOT** read `input.value` (password, OTP, or any input) to set `loginChromeVisible` or `appChromeVisible`. Use presence / visibility of login chrome vs app chrome only (e.g. a landmark exists and is shown). Values stay in the EHR fields.

Signed-out is true when any of these hold:

1. Path is the locked login URL (`/login` or a prefix of it — confirm trailing-slash / query behavior on a live session).
2. `loginChromeVisible === true`.

Signed-in is true when origin matches **and** login is not showing **and** `appChromeVisible === true`.

Otherwise `unknown`. A mid-session expiry that has not yet redirected to `/login` may stay `signed_in` until Suno navigates. Document that as a spike limitation, do not paper over it by reading cookies.

On the login page the floating panel must sit **clear of** the form (ledger). Classification still runs. The login fixture **MUST NOT** put inputs in the shadow (B2).

### Best-effort identity and practice

`extractIdentity(signals: IdentitySignals)` only. `IdentitySignals` is optional staff / practice **strings already visible in page chrome** (B1). Classify never receives a node.

- Prefer **visible staff chrome**: display name, practice/clinic switcher label, copied into those optional strings by the content script.
- Do **not** scrape the patient chart, notes, DOB, insurance, or audiogram.
- Do **not** echo a patient name into the panel.
- **No raw ehr id in the panel** (accepted). Page class only.
- If either string is missing, show `not_observed`. That is success for a best-effort field.
- Isolated world can read the DOM. It cannot read page `window` objects. **H5:** path A only. MAIN-world (B) is **CLOSED** even though users-me exists in the SPA store. Ford box: greeting/practice were visible in the shell, but no PHI-safe structural selector was recorded, so `not_observed` is correct. Do not add a MAIN-world probe. Do not scrape `/patients` list text.

### Page classes

`classifyPage(url)` is **pure URL-in** (B1, B4). No `PageSignals` DOM blob. No `Element`.

| Class | How we know | After Mark-locked live paths |
| --- | --- | --- |
| `login` | `/login` | **Emit this.** |
| `scheduler` | `/scheduling` or prefix `/scheduling/` | **Emit this.** |
| `visit_detail` | `/patients/{digits}/appointments/{digits}` (optional trailing slash). Match **before** bare patient id. | **Emit this.** |
| `patient_detail` | `/patients/{digits}` or `/patients/{digits}/` | **Emit this.** Digits only. |
| `other` | `/patients` or `/patients/` (list), `/home`, `/medical-scribes`, non-digit slugs, other in-origin | **Emit this.** |
| `unknown` | Origin not ok, or URL unparseable | Off-origin. |

A builder who maps the patients **list** or a non-digit slug to `patient_detail` **fails B3**. Do not show raw ids in the panel (accepted: page class only). `parseSunoPathIds` may parse digits for later; PanelState does not carry them this slice.

Suno is almost certainly a client-routed SPA. The **content script owns observation** (B4): `navigation` events and/or `popstate` / `MutationObserver`. On a pathname change it reads `location.href`, calls the pure classify functions with that URL string (+ already-built signal structs), and calls `mountSpikePanel` again. Host count stays 1. Classify does not observe anything.

---

## 4. Sidecar / debug panel

The panel is **in the tab**, created by the content script, visible next to Suno.

Visible on every open render:

- **SPIKE / not-for-PHI-sharing** banner (unmissable). Copy states this is FEAT-54 Increment-001, a spike, **not for sharing PHI**, not a production overlay, and that it does not call Quiver.
- Origin check: `app.suno.tech` / inactive (inactive means the script should not have mounted — defensive).
- Session class: `signed_out` | `signed_in` | `unknown`.
- Page class: `login` | `scheduler` | `patient_detail` | `visit_detail` | `other` | `unknown`.
- Identity: staff display name and practice label, or `not_observed`.
- **Loading** and **error** states (B5): explicit renders (“classifying…,” “classification failed”). Banner **MUST** still be present on both. No happy-path-only panel.

The panel consumes `{ originOk, session, page, identity }` **in-process** from the classify seams, or a `loading` / `error` flag from the content script. **H1:** no `fetch` / XHR / WebSocket / EventSource. It does not need a service worker. It does not log patient fields. Staff display name already visible in Suno chrome may appear in the panel; do not add it to `console`. No raw ehr id. **H3:** patient name / DOB / notes in the page must not appear in panel `textContent`.

---

## 5. Corporate README (implementation follow-up)

`apps/sidecar/README.md` is the install surface. It is not operator-docs.

Must include:

1. **Chrome unpacked (primary).** `chrome://extensions` → Developer mode → Load unpacked → select `apps/sidecar` (or its `dist/` emit if that is what the manifest loads). Open `https://app.suno.tech/login`. Expect an **in-tab** floating panel with the SPIKE / not-for-PHI-sharing banner + `signed_out` + `login`, next to the login UI, not covering the password field.
2. **Signed-in check.** After a real clinician login, expect the same in-tab panel showing `signed_in` and a page class. Identity may be `not_observed`.
3. **Edge notes.** Same MV3 package. `edge://extensions` → Developer mode → Load unpacked. The spike UI is the in-tab panel, so Edge’s sidebar / `chrome.sidePanel` support does not gate Increment-001. If a managed browser strips content scripts on that origin, say so after a real check.
4. **Managed Chrome / Edge.** Unpacked extensions are often blocked by enterprise policy. Point IT at an allowlist / forcelist for this extension id once packed for internal distribution. Do not invent GPO XML in this increment. No Web Store listing.
5. **Later path (not this increment):** Chrome / Edge `sidePanel` could render the same classification model in browser chrome. That needs a new permission and a Mark re-lock. Do not ship it in the spike.
6. **Permission justification table** (copy into the README; Blackhat reviews this table):

| Manifest entry | Why Increment-001 needs it | Why not broader |
| --- | --- | --- |
| `host_permissions`: `https://app.suno.tech/*` | Origin lock next to the static content-script match | Not `<all_urls>`. Not `https://*.suno.tech/*`. Not `https://prod.suno.tech/*` (API). **Does not authorize `fetch`/XHR/WS/SSE** to this host or any other (**H1**). |
| `content_scripts.matches`: same origin | Observe URL + visible chrome; mount the in-tab floating panel | Static match only. No `scripting` permission. |
| `content_scripts.all_frames`: **`false`** | **H2.** Inject only the top `app.suno.tech` frame. Nested iframes (SSO, payments, Noah, about:blank children) are not the EHR chrome we classify and must not get a second panel or a second observer. | Never `true`. A true value would run the spike inside frames we do not understand and could cover password/MFA hosted in a child frame. |
| **Not** `match_about_blank` | **H2.** Blank frames are not Suno. Injecting there is a confused-deputy path (extension script in a frame with an opaque origin). | Omit the key. `git grep` must not find it. |
| **Not** `sidePanel` | Spike UI is the in-tab panel (Mark lock) | Optional later path only. Adding it now is an unused permission. |
| **Not** `action` popup | Panel is in the tab | No second product UI. |
| **Not** `cookies` | Session class does not need the cookie jar | Would be credential theft. |
| **Not** `storage` | Nothing to persist | Would become a PHI store. |
| **Not** `tabs` | Content script already runs on the matched tab | Would read unrelated tab URLs. |
| **Not** `scripting` | Manifest `content_scripts` is enough | Would allow arbitrary inject. |
| **Not** `webRequest` / `declarativeNetRequest` | We do not intercept Suno traffic | Would see tokens and PHI payloads. |
| **Not** `identity` | No Quiver OAuth | Out of increment. |
| **Not** `debugger` | No. | |
| **Not** clipboard / `nativeMessaging` | No. | |
| **Not** any network API in source | **H1.** No `fetch`, XHR, `WebSocket`, `EventSource` — including to `app.suno.tech`. | Observer. `host_permissions` is not a client. |

---

## 6. Seams and Done-when tests (no Quiver API)

Design the rules as pure functions so tests do not load Chrome and do not call Quiver ([R10.6](../../docs/dev/engineering-standards.md)). **B1 is the type contract.**

```ts
type SessionSignals = {
  loginChromeVisible: boolean
  appChromeVisible: boolean
}

type IdentitySignals = {
  staff?: string
  practice?: string
}
```

Those two types are **closed**. Do not add fields. Do not pass a third boolean “from the DOM.”

| Seam | Input | Output | Must not accept |
| --- | --- | --- | --- |
| `classifyOrigin` | URL string | `{ ok, reason }` — `ok` only for `https://app.suno.tech` | `Element`, `Document`, `chrome` |
| `classifySession` | URL + `SessionSignals` | `signed_out` \| `signed_in` \| `unknown` | `Element`, `Document`, `chrome` |
| `classifyPage` | URL string or in-origin pathname | page class (`login` / `scheduler` / `visit_detail` / `patient_detail` / `other`) | `Element`, `Document`, `chrome`, extra signal structs |
| `extractIdentity` | `IdentitySignals` | `{ staff, practice }` or `not_observed` | `Element`, `Document`, `chrome` |
| `mountSpikePanel` | `Document` + panel state (`loading` \| `error` \| classified) | Host (named id constant) + open shadow | `.focus()`; inputs on the login fixture |

The content script is the only adapter: observe SPA nav (B4), query the live DOM **without reading input `.value` (H4)**, fill `SessionSignals` / `IdentitySignals`, call classify with URL + those structs, mount or update the panel. Tests never import `chrome`. Classify tests never construct a `Document`. Panel tests use jsdom (or the repo’s existing jsdom stack) and a synthetic document. **H1:** adapter does not call `fetch` / XHR / WS / SSE.

**Done when** (Increment-001 implementation PR, not this plan PR). Every line is required.

1. Chrome unpacked load on `https://app.suno.tech/login` shows the **in-tab** floating panel with SPIKE / not-for-PHI-sharing + `signed_out` + `login`, not covering the password field.
2. Same build on a non-Suno origin injects nothing (`content_scripts` match fails); `classifyOrigin` is false.
3. After a live sign-in with shell nav, `/scheduling` shows `signed_in` + `scheduler`; `/login` stays `signed_out` + `login`; digit patient/visit paths show `patient_detail` / `visit_detail`; `/patients` list shows `other`. Identity is `not_observed` (this pass: no PHI-safe selector).
4. Identity is either observed chrome or `not_observed`. Never a fabricated name. Never a raw ehr id.
5. Unit tests (Vitest, synthetic fixtures, fake ids only) would have **failed** before the classifier / mount helper existed ([R10.1](../../docs/dev/engineering-standards.md)):
   - `https://app.suno.tech/login` → origin ok, `signed_out` (with `{ loginChromeVisible: true, appChromeVisible: false }`), page `login`
   - `https://prod.suno.tech/...` → origin **not** ok
   - `https://example.com/` → origin not ok
   - **B3 (live):** `classifyPage('/patients/2540263/')` → `patient_detail`; `classifyPage('/patients/2541797/appointments/10217020')` → `visit_detail`; `/patients` list → `other`; `/scheduling` → `scheduler`. Non-digit slugs → `other`. No names/emails in fixtures.
   - empty `IdentitySignals` → `not_observed`
   - `{ loginChromeVisible: true, appChromeVisible: false }` even if the path is odd → `signed_out` (negative: not `signed_in`)
   - **B2:** `mountSpikePanel` uses the **named host id constant**; all CSS is inside `host.shadowRoot`; login fixture has **zero** `input, textarea, select` in the shadow; `panel.ts` has **no** `.focus()`; second call does not add a second host
   - **B4:** a pathname change (observer helper given a new URL string, or jsdom location update + content-script observe function) updates panel fields; host count stays **1**
   - **B5:** `loading` and `error` mounts still contain the SPIKE / not-for-PHI-sharing banner
   - **H3:** a document fixture that contains synthetic patient **name**, **DOB**, and **note** strings; after map + `mountSpikePanel`, `host.shadowRoot.textContent` contains **none** of those three strings
   - **H4:** session adapter fixture with filled password/OTP inputs still only produces `{ loginChromeVisible, appChromeVisible }` from chrome presence; those input values do not appear in signals or panel text; adapter source does not read `.value`
6. No test reads `_sandbox/` or `_localdata/` ([R9.9](../../docs/dev/engineering-standards.md)).
7. README contains the permission table, including **H2** `all_frames: false` / no `match_about_blank`, and names `sidePanel` as a later path only.
8. `git grep` over `apps/sidecar` finds **none** of: `api-client`, `@quiver/types` product import, Cognito, `chrome.cookies`, `chrome.sidePanel`, `prod.suno.tech`, `<all_urls>`, `match_about_blank`, `fetch(`, `XMLHttpRequest`, `WebSocket`, `EventSource` (**H1**, **H2**).
9. Manifest has explicit `all_frames: false` (**H2**).
10. **B6:** Implementation PR **pastes** the full local `pnpm test` / `pnpm --filter @quiver/sidecar test` output. Red local = not done. Missing paste = not done.
11. **ci-pr:** `pnpm lint`, `pnpm typecheck`, `pnpm build`, and `pnpm test` are green with `@quiver/sidecar` in the workspace. api/web/care/apex still pass. No `ci-pr.yml` edit unless a documented turbo filter is the only way (default: no filter). `deploy-test.yml` and root `pnpm dev` unchanged.

---

## 7. Attack surface

**What the extension can see:** whatever the signed-in clinician already sees on `app.suno.tech`, plus URL path. That includes PHI on patient and visit pages.

**What Increment-001 is allowed to do with that:** classify page and session; optionally copy **staff** display name and **practice** label that are already in page chrome; show those in the in-tab floating panel.

**What it must not do:** persist PHI; **any network I/O (H1)** including to `app.suno.tech`; echo patient name/DOB/notes into the panel (**H3**); read input `.value` (**H4**); log patient identifiers; read cookies; intercept requests; inject into iframes / `about:blank` (**H2**); ship a product overlay; open a Web Store distribution path.

Injecting a host node **is** new page coupling versus a `sidePanel` page. That is the Mark-locked tradeoff: a smaller permission set (no `sidePanel`) and a visible spike, in exchange for one Shadow-DOM host on `app.suno.tech`. Blackhat reviews that host: no input capture, no covering of password/MFA, no reading of our own panel as “Suno chrome,” no style leak.

```mermaid
flowchart TB
  subgraph allowed [Allowed]
    url["URL on app.suno.tech"]
    chrome["Visible staff / practice chrome"]
    panel["In-tab floating panel + SPIKE banner"]
  end
  subgraph forbidden [Forbidden]
    cookies["Cookies / tokens / MFA"]
    quiver["Quiver API / OAuth"]
    productOverlay["Product overlay / chart actions"]
    sidePanelNow["chrome.sidePanel in this increment"]
    store["Web Store"]
    persist["chrome.storage of PHI"]
    apiHost["prod.suno.tech"]
    anyNet["fetch / XHR / WS / SSE any origin"]
    inputVal["input.value password OTP any"]
  end
  url --> panel
  chrome --> panel
  cookies -.-> panel
  quiver -.-> panel
  anyNet -.-> panel
  inputVal -.-> panel
```

Dashed edges are refusals, not data flow.

Blackhat review gate: **H1–H5**, permission table (`all_frames: false`, no `match_about_blank`, no network), identity path A only (MAIN B CLOSED), **open** shadow (closed withdrawn), raw ehr ids out, no persist.

---

## 8. Decision ledger

Silent calls, **least-confident first**. Implementation must not fill these with guesses. Discover on a live `app.suno.tech` session, or leave `unknown` / `not_observed`.

### Mark live fingerprint (signed-in `app.suno.tech`) — field names only

Recorded from Mark. **Do not commit** any real `/users/me` JSON, Documo JWT, clinic address/phone, EIN/NPI, or tokens. Synthetic names/ids only if a later test needs a stand-in.

After login, the **Suno React app** (not the extension) calls `GET https://prod.suno.tech/api/auth/users/me/` and receives staff identity. **Field names only:**

- `first_name`, `last_name`, `id`, `email`, `role`
- `groups[].name`
- `practice.{id, name}`
- `default_clinic.{id, name, display_name, …}` (other clinic fields exist; do not copy address/phone or live values into the repo)

**Hard rules this discovery does not change:**

- **H1:** the extension **MUST NOT** `fetch` / XHR / WebSocket / EventSource to `prod.suno.tech` or any origin. That request is Suno’s. We do not replay it. Never fetch `prod.suno.tech`.
- **H5 identity lock (Blackhat, after this fingerprint):**

  | Path | What | Increment-001 |
  | --- | --- | --- |
  | **A** | Isolated-world **visible DOM + URL** only | **LOCKED. Prefer A.** |
  | **B** | MAIN-world read of the SPA store populated by users-me | **CLOSED.** Do not implement. Existence of users-me in the SPA does **not** open B. |

- If name / practice are not in visible isolated-world DOM, `not_observed` is the **correct** answer. Empty `IdentitySignals` is success, not a bug to fix with MAIN or a Partner API call.

### Ford box live pass (Mark signed in, path A DOM/URL only)

Observed SPA paths: `/login`, `/home`, `/scheduling` (high value — scheduling tab first), `/patients` (high value — then patients), `/medical-scribes`. No patient chart or visit was opened. No MAIN world. No network. No `/users/me` replay.

- **Page (Mark-locked):** `/login` → `login`; `/scheduling` → `scheduler`; `/patients/{digits}/appointments/{digits}` → `visit_detail`; `/patients/{digits}` → `patient_detail`; `/patients` list and other in-origin → `other`. Appointments before bare patient id. Digits only. No names/emails in fixtures.
- **Session:** password `input` presence → `loginChromeVisible`. `appChromeVisible` from a shell `<a href>` to `/scheduling` or `/patients` (attribute only; not the staff name; not input `.value`).
- **Identity (Blackhat 2026-09-16):** Ask A `selectedClinic` allowlist may yield `practice_only`. Ask B MAIN cache is **stubbed empty** (path unknown; do not walk `window`). Ask C fetch denied. `observed` only when allowlisted staff + practice exist. Do not scrape list/chart. No real payloads in the repo.
- **Observe-only (Mark, hard):** do not accidentally change data. No network, no Quiver writes, no forms that mutate Suno, no POST/PUT/PATCH/DELETE. Do not click EHR buttons, fill scheduling/patient fields, or autosubmit. Live check = clinician navigates existing tabs; we only read the spike panel. Never create/edit appointments, patients, visits, or notes to “confirm” a class.

1. **Scheduler URL and DOM.** Live: `https://app.suno.tech/scheduling` (prefix `/scheduling/`). Not a guessed `/scheduler`. Page class `scheduler`. Session `signed_in` when shell nav hrefs are present.
2. **Dock that sits next to the EHR without covering login/MFA or primary chart.** Default hypothesis is a right-edge rail. Suno may already own that edge (nav, chat, a native rail). A live pass must pick a rectangle that does not cover password/MFA or the appointment canvas. If every edge collides, shrink; do not become a modal.
3. **z-index vs Suno dialogs.** A floating host can sit above or below Suno modals. Prefer *below* blocking dialogs and *above* the page background. Confirm live. Do not use an extreme `z-index` that traps focus over MFA.
4. **Signed-in chrome fingerprint.** Live: shell `<a href>` to `/scheduling` or `/patients` (Ford box). Presence only. Do not key off the staff person's name string. Do not invent CSS class names. Login still uses password-input presence.
5. **Whether staff / practice identity is in the isolated-world DOM.** Account menu paints display name + practice, no email/staff id. Ask A `selectedClinic` is the isolated join path. Do not scrape list/chart.
6. **MAIN-world probe (Ask B).** Static MAIN script **approved** without `scripting`. Cache locator **unknown** — stub posts empty payload; isolated origin-checks. Do not walk `window` keys. Do not hook auth or network I/O. Fetching users-me is Ask C and stays **denied**.
7. **Attach target.** `document.documentElement` vs `body` vs a non-React landmark. Attaching inside Suno’s React root can get the host wiped on re-render. Discover live; tests use a bare document.
8. **Patient and visit URL shapes.** Mark-locked: `/patients/{digits}/appointments/{digits}` → `visit_detail`; `/patients/{digits}` → `patient_detail`; `/patients` list → `other`. Appointments first. Digits only. Panel still shows page class, not raw ids. `parseSunoPathIds` is a pure helper for later. Still only `app.suno.tech`.
9. **SPA navigation signal.** Path-based vs hash-based vs fully virtual. **B4:** content script owns observation; classify stays URL-in. Confirm live that `pathname` updates without reload. Done-when is host count 1 after a pathname change, not a guessed event name.
10. **Login path variants.** Mark locked `https://app.suno.tech/login`. Trailing slash, query (`?next=`), and SSO bounce URLs are unknown. Treat those as signed-out only after a live look. Do not add extra hosts for an IdP.
11. **Raw ehr id in the panel.** **Accepted: no.** Page class only.
12. **Shadow DOM vs plain div.** **B2:** all CSS inside **open** shadow. Blackhat withdrew a closed-shadow ask — do not switch to closed. Revisit only if a live pass shows the corporate browser breaking open shadow — then stop and ask Bob/Blackhat; do not dump CSS onto the page.
13. **Background service worker.** Default **none** in Increment-001. Revisit if a later `sidePanel` path needs a hub.
14. **Bundler.** Live Load unpacked on `app.suno.tech` threw `Cannot use import statement outside a module` at `dist/content.js:1` even with manifest `type: module`. **Exception fired:** local `esbuild` IIFE at `apps/sidecar` only (`dist/content.js`, no top-level import/export). Not a root bundler. Not Vite. Typecheck stays `tsc --noEmit`.
15. **ADR now vs later.** **Accepted: no ADR** in Increment-001. Path is already `apps/sidecar`. Revisit when the sidecar calls Quiver, persists state, or adopts `sidePanel`.

---

## 9. Implementation order (after Bob + Blackhat, not this PR)

1. Create `apps/sidecar` (`@quiver/sidecar`) with `lint` / `typecheck` / `build` / `test` scripts, lockfile update, manifest (empty `permissions`, static match, **`all_frames: false`**, no `match_about_blank`, no `sidePanel`) + `mountSpikePanel` (B2 open shadow) + README (H2 rows). **`build` emits one classic IIFE** at `dist/content.js` (esbuild; Chrome refused ESM). Confirm root `pnpm lint`, `typecheck`, `build`, `test` still pass. Load unpacked from that app. Confirm the in-tab panel appears only on `app.suno.tech` and shows the SPIKE / not-for-PHI-sharing banner.
2. Land `classifyOrigin` / `classifySession` / `classifyPage` / `extractIdentity` with the **B1** type contracts. Login URL + negative-origin tests.
3. Mark-locked pathnames: visit_detail and patient_detail from digit segments; list stays `other`; scheduling → `scheduler`. Identity stays `not_observed`. Observe-only. Users-me remains Suno’s call — never replay it.
4. Content script owns SPA observation (B4) → classify (URL + structs) → `mountSpikePanel` update. Host count 1. Adapter does not read input `.value` (**H4**). No `fetch`/XHR/WS/SSE (**H1**). No `chrome.sidePanel`. No MAIN world (**H5**). No `api-client`.
5. **B6:** run `pnpm --filter @quiver/sidecar test`. Paste the output on the implementation PR. Red = not done. ci-pr turbo must also be green.
6. Stop. Later increments (product overlay, Quiver OAuth, PHI reconcile, optional `sidePanel` surface) are other plans.

---

## 10. Review routing

| Reviewer | Reads | Blocks build if |
| --- | --- | --- |
| Bob (craft) | Craft-passed @ `7358c61e` **with send-backs B1–B6**. Re-read those rows as Done-when, not notes. Path is now `apps/sidecar` (Mark); B6 paste is from that package. Live B3: `/scheduling` is `scheduler`; `/patients` list is `other`; `{digits}` patient/visit paths emit detail classes. | Any send-back treated as optional; classify takes `Element`/`Document`/`chrome`; `mountSpikePanel` uses `.focus()`, page CSS, or a second host; `/patients` **list** emits `patient_detail`; invented `/scheduler` slug; raw ehr id in the panel; loading/error omit the banner; implementation PR missing or red `pnpm test` paste |
| Blackhat (permissions / PHI) | Ask A + Ask B approved 2026-09-16 with locks. Ask C denied. **H1–H7**. Static MAIN only; no `scripting`. Never fetch `prod.suno.tech`. | Any `fetch`/XHR/WS/SSE; `scripting` or extra permission; `localStorage` outside the named helper; key iteration; banned extras in panel; `window` key walk; real users-me payload; `all_frames` not false; `match_about_blank`; PHI echo; input `.value`; persist; patient ehr id in the panel |
| Mark | Merge of this plan branch; merge of any later implementation branch; visible-sidecar lock; **path `apps/sidecar`**; **observe-only** (no data change) | Spike UI implemented as Chrome `sidePanel`; code placed under `extensions/`; ci-pr broken on api/web/care/apex; any click/fill/submit/autosubmit of Suno chrome; any write to Quiver or the EHR; live verification that creates/edits appointments, patients, visits, or notes |

Implementation is on this branch (`apps/sidecar`). Observe-only. Ask A implemented. Ask B MAIN stub (cache path unknown). Ask C denied. No merge to `master` by the agent. Synthetic fixtures only. Never fetch `prod.suno.tech`.
