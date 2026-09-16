---
name: FEAT-54 Increment-001 Suno sidecar spike
overview: "Plan only. MV3 Chrome-first sidecar that detects Suno on origin https://app.suno.tech, classifies signed-in vs signed-out without reading cookies/passwords/MFA, best-effort staff/practice identity from page-exposed DOM/JS, page classes (scheduler, patient detail, visit detail, plus others as discovered), and a spike-banner debug panel. No Quiver OAuth, overlay, PHI API calls, or Web Store. Code lives outside ci-pr apps."
todos:
  - id: path-and-ci-isolation
    content: "Create extensions/suno-sidecar outside the pnpm apps/* workspace so ci-pr turbo (lint/typecheck/build/test) and deploy-test do not pick it up. Own package.json; do not add extensions/* to pnpm-workspace.yaml in this increment."
    status: pending
  - id: mv3-manifest
    content: "MV3 manifest locked to host_permissions + content_scripts matches https://app.suno.tech/* only. permissions = [sidePanel]. Optional action manifest key (not a permission) only if a toolbar click is the open gesture. No cookies, storage, tabs, scripting, webRequest, identity, debugger, clipboard, nativeMessaging, or <all_urls>."
    status: pending
  - id: classify-seams
    content: "Pure functions (no chrome, no fetch) for origin / session class / page class / best-effort identity. Content script maps live DOM+URL into signals. Isolated world first; MAIN-world probe only if a live session proves identity is JS-only."
    status: pending
  - id: sidecar-panel
    content: "chrome.sidePanel debug UI with a visible SPIKE banner. Renders session class, page class, identity-or-not-observed. Does not overlay Suno. No Quiver network."
    status: pending
  - id: live-fingerprint-pass
    content: "On a signed-in app.suno.tech session, record URL patterns and DOM/JS fingerprints for login, scheduler, patient detail, visit detail, and any other classes. Do not invent hosts or scheduler paths. Commit only redacted synthetic fixtures (R9.9)."
    status: pending
  - id: corporate-readme
    content: "Unpacked-install README (Chrome first, Edge notes) plus the Blackhat permission-justification table. Corporate allowlist note only — no Web Store."
    status: pending
  - id: done-when-tests
    content: "Vitest on the classify seams with synthetic fixtures. Prove each panel state without Quiver API or live Suno. Negative cases for wrong origin, login URL, and missing identity."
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

**Increment-001 is a local observer.** It classifies the page the clinician already has open and shows that classification in a debug sidecar. It is not a Quiver client.

The [`AGENTS.md`](../../AGENTS.md) done bar (types → route → `api-client` → UI → `updocs` → PHI audit) does **not** apply: there is no Quiver resource, guard, slug, or operator-doc page in this increment. [`docs/dev/engineering-standards.md`](../../docs/dev/engineering-standards.md) **R10** still applies to the classifier. Identity / PHI hard lines in `AGENTS.md` still apply to anything the panel displays or stores.

```mermaid
flowchart LR
  sunoPage["app.suno.tech tab"]
  content["Content script isolated world"]
  classify["Pure classify seams"]
  sw["MV3 service worker"]
  panel["Side panel + SPIKE banner"]

  sunoPage --> content
  content --> classify
  classify --> sw
  sw --> panel
```

No arrow leaves the browser toward Quiver. No arrow reads `document.cookie`, password fields, or MFA widgets.

---

## 1. What this increment is, and is not

### In scope

- Chromium Manifest V3 extension, **Chrome first**, Edge notes in the README.
- Detect that the active tab origin is exactly `https://app.suno.tech`.
- Classify **signed-in vs signed-out** without stealing cookies, passwords, or MFA.
- **Best-effort** staff identity and practice name from DOM or page JS **already exposed** to the page. Absence is a valid result (`not_observed`).
- Page classes: **scheduler**, **patient detail**, **visit detail**, plus any others a live session actually shows. Login is its own class. Everything else is `other` or `unknown`, never a guessed product name.
- Sidecar / debug panel with a permanent **SPIKE** banner so nobody mistakes this for a shipped overlay.
- Corporate **Load unpacked** README, Edge notes, and a permission-justification table for Blackhat.
- Seams and Done-when tests that prove panel state **without** the Quiver API and without CI talking to Suno.

### Out of scope (will not touch)

| Forbidden | Why it is out |
| --- | --- |
| Quiver OAuth / Cognito / `packages/api-client` | Increment-001 is not a Quiver client. [`planning/context/system-architecture.md`](../../planning/context/system-architecture.md) “Chrome extension = client of the same REST API” is a later increment. |
| Overlay on Suno | Product chrome painted on the EHR is a later increment. This is a browser side panel, not a page overlay. |
| Quiver PHI calls | No `fetch` to Quiver. No CDR, Bullseye, clinical-review, or harvest routes. |
| Chrome Web Store / Edge Add-ons | Corporate unpacked only. |
| `apps/api`, `apps/web`, `apps/care`, `apps/apex`, `apps/ztheme`, `packages/*` | Do not edit existing ci-pr apps or shared packages. |
| `pnpm-workspace.yaml`, root `package.json` scripts, `turbo.json`, `.github/workflows/*` | Keep turbo and deploy-test on the current five apps. |
| Suno Partner API (`https://prod.suno.tech`) | Different host. Already used server-side by CDR harvest. The extension must not call it. |
| `chrome.cookies`, `webRequest`, `debugger`, `identity`, `clipboardRead` / `clipboardWrite`, `nativeMessaging`, `<all_urls>` | Attack-surface hard no. |
| `chrome.storage` of page contents, patient names, DOB, notes, or raw HTML | No persistence of PHI. Panel state is ephemeral. |
| Reading `document.cookie`, password inputs, OTP/MFA inputs | Session class comes from URL + visible app chrome, not credentials. |
| Invented Suno hosts or scheduler paths | Discover on a live session or leave `unknown`. |
| Operator-docs / `pnpm updocs` | `.cursor/plans` and `extensions/` are repo-only. Do not link them from a manifest page. |
| ADR in `docs/adr/` | Spike. Write an ADR when a later increment becomes a Quiver client or persists anything. R0.5 is recorded in the decision ledger below. |

---

## 2. Where the code lives

**Proposed path: `extensions/suno-sidecar/`**

Not `apps/suno-sidecar`.

[`pnpm-workspace.yaml`](../../pnpm-workspace.yaml) globs `apps/*` and `packages/*`. [`ci-pr.yml`](../../.github/workflows/ci-pr.yml) runs `pnpm lint`, `pnpm typecheck`, `pnpm build`, and `pnpm test` via turbo across that workspace. [`deploy-test.yml`](../../.github/workflows/deploy-test.yml) builds API + web + Care/Apex on push to `master`. [`eslint.config.mjs`](../../eslint.config.mjs) scopes React rules to `apps/web`, `apps/ztheme`, and `packages/core-ui` only.

`apps/suno-sidecar` would become a workspace package the moment it has a `package.json`. That is the architecture home for a **future** Quiver-client extension ([system-architecture.md](../../planning/context/system-architecture.md) § Multiple front ends: “room for more apps later, e.g. extension build targets”). Increment-001 is not that client. Putting a spike there either (a) adds turbo tasks that can fail `ci-pr` for reasons unrelated to API/web, or (b) adds dependencies that mutate the root lockfile.

`extensions/suno-sidecar` is therefore the Increment-001 home:

- Not matched by `apps/*`. Turbo does not see it. Existing ci-pr apps stay the ci-pr apps.
- Do **not** add `extensions/*` to `pnpm-workspace.yaml` in this increment.
- Own `package.json` (`private`, local `vitest` / `typescript` scripts). Install and test from that directory. Do not add it to root `pnpm dev`.
- TypeScript, to match the repo language. Keep the surface small enough that root `lint-staged` (`eslint --fix` on staged `*.ts`) does not need a new shared package. If a file is staged as `.ts`, it must satisfy the root ESLint `baseConfig` already applied repo-wide.
- **Graduation (later increment, not this one):** when the sidecar becomes a Quiver API client, move or re-home it as `apps/suno-sidecar`, add lint / typecheck / build / test scripts that pass, join the workspace, and reuse `@quiver/types` + `@quiver/api-client`. Record that move in an ADR.

Proposed tree (implementation follow-up only; **do not create these files in the plan PR**):

```text
extensions/suno-sidecar/
  README.md                 # unpacked install, Edge notes, permission table
  manifest.json             # MV3, origin-locked
  package.json              # private; not a workspace member
  tsconfig.json
  vitest.config.ts
  src/
    background.ts           # service worker: message hub, sidePanel enablement
    content.ts              # isolated-world observer → signals
    classify.ts             # origin / session / page / identity — no chrome, no fetch
    types.ts
    panel/
      index.html
      panel.ts
  tests/
    classify.test.ts
    fixtures/               # synthetic HTML + URLs; fake ids only (R9.9)
```

---

## 3. MV3 shape (Chrome first)

### Manifest locks

- `manifest_version`: 3
- `host_permissions`: `["https://app.suno.tech/*"]` only
- `content_scripts[0].matches`: `["https://app.suno.tech/*"]` only
- `content_scripts[0].run_at`: `document_idle` (rendered chrome, not a blank shell)
- `content_scripts[0].world`: default **ISOLATED** (see ledger item on MAIN world)
- `permissions`: `["sidePanel"]` only
- `action`: optional **manifest key** (not a permission) so the toolbar click can call `chrome.sidePanel.open` (user gesture; Chrome 116+). No popup HTML in this increment.
- `side_panel.default_path`: the debug panel HTML
- `background.service_worker`: the hub
- Do **not** declare `optional_host_permissions` for other hosts
- Do **not** declare `cookies`, `storage`, `tabs`, `scripting`, `webRequest`, `identity`, `debugger`, clipboard, or `nativeMessaging`

A static `content_scripts` match is enough to read the Suno tab. The generic “side panel needs `tabs` + `scripting` + `<all_urls>`” pattern is for extensions that inject on demand from the panel. We do not do that. Declaring `tabs` would expose URLs of unrelated tabs. Declaring `scripting` would allow arbitrary inject. Both are refused.

Enable the side panel only when the tab origin is `https://app.suno.tech` (`sidePanel.setOptions({ tabId, enabled })`). On every other origin the panel is disabled. The classifier also re-checks origin so tests do not depend on Chrome.

### Sidecar is the browser side panel, not a Suno overlay

`chrome.sidePanel` (Chrome 114+) sits **beside** the page. It does not mutate Suno DOM and it is not an overlay. That is the Increment-001 UI.

Do not inject a fixed-position `<div>` into `app.suno.tech`. That is an overlay, and overlay is out of scope.

Toolbar action (if present) only opens the side panel. It is not a second product UI.

### Session class, without stealing the session

Never: `document.cookie`, `chrome.cookies`, password `input` values, OTP/MFA field values, network sniffing, or token storage.

Signed-out is true when any of these hold:

1. Path is the locked login URL (`/login` or a prefix of it — confirm trailing-slash / query behavior on a live session).
2. Visible login chrome is present (selector **discovered live**; tests use a fixture, not a guessed class name).

Signed-in is true when origin matches **and** login is not showing **and** signed-in chrome is present (selector **discovered live**).

Otherwise `unknown`. A mid-session expiry that has not yet redirected to `/login` may stay `signed_in` until Suno navigates. Document that as a spike limitation, do not paper over it by reading cookies.

### Best-effort identity and practice

Read only what the page already shows or already puts on `window` for its own SPA.

- Prefer **visible staff chrome**: display name, practice/clinic switcher label.
- Do **not** scrape the patient chart, notes, DOB, insurance, or audiogram.
- Do **not** echo a patient name into the panel.
- Patient / visit **ehr ids in the URL**, if present, may be classified as “id present” for page class. The panel **does not display the raw id** unless Blackhat later says yes. Increment-001 default: page class only.
- If nothing is exposed, show `not_observed`. That is success for a best-effort field.
- Isolated world can read the DOM. It cannot read page `window` objects. A MAIN-world probe is a separate, Blackhat-gated step (ledger). Do not add it “just in case.”

### Page classes

| Class | How we know | Confidence before a live session |
| --- | --- | --- |
| `login` | Locked URL `https://app.suno.tech/login` | Locked |
| `patient_detail` | URL shape **candidate** `/patients/{ehrId}/` from the current-month-performance deep-link plan (not yet in shipped code). Confirm live. | Hypothesis |
| `visit_detail` | URL shape **candidate** `/patients/{patientEhrId}/appointments/{visitEhrId}` from the same plan. Confirm live. | Hypothesis |
| `scheduler` | **No path in this repo.** Discover on a live session. Do not invent `/scheduler`. | Unknown |
| `other` | Origin matches, path is none of the above, and we have a label from the live pass (e.g. a real settings or list URL). | Discover |
| `unknown` | Origin matches but we cannot classify. | Default |

Classification prefers **URL** over DOM when both exist, because URL tests do not need PHI-bearing markup. DOM fingerprints are a fallback after the live pass, stored as synthetic fixtures with fake ids ([R9.9](../../docs/dev/engineering-standards.md): never copy a real Suno page into the repo).

Suno is almost certainly a client-routed SPA. The content script must observe `pathname` changes (`navigation` events and/or `popstate` / `MutationObserver`). Do not assume a full reload.

---

## 4. Sidecar / debug panel

Visible on every render:

- **SPIKE** banner (unmissable). Copy states this is FEAT-54 Increment-001, not a production overlay, and that it does not call Quiver.
- Origin check: `app.suno.tech` / inactive.
- Session class: `signed_out` | `signed_in` | `unknown`.
- Page class: `login` | `scheduler` | `patient_detail` | `visit_detail` | `other` | `unknown`.
- Identity: staff display name and practice label, or `not_observed`.
- Empty / loading / error: “waiting for content script,” “not Suno,” “classification failed.” No happy-path-only panel.

The panel consumes a small message `{ originOk, session, page, identity }` from the service worker. It does not `fetch`. It does not log patient fields (`console.log` of names, DOB, notes, or ehr ids is a PHI leak into local logs). Staff display name already visible in Suno chrome may appear in the panel; do not add it to `console`.

---

## 5. Corporate README (implementation follow-up)

`extensions/suno-sidecar/README.md` is the install surface. It is not operator-docs.

Must include:

1. **Chrome unpacked (primary).** `chrome://extensions` → Developer mode → Load unpacked → select `extensions/suno-sidecar` (or its build output if a bundler is required). Open `https://app.suno.tech/login`. Open the side panel from the toolbar action. Expect SPIKE banner + `signed_out` + `login`.
2. **Signed-in check.** After a real clinician login, expect `signed_in` and a page class. Identity may be `not_observed`.
3. **Edge notes.** Same MV3 package. `edge://extensions` → Developer mode → Load unpacked. Edge 114+ exposes `chrome.sidePanel`. If a managed Edge build hides the extension side panel, say so in the README after a real check — do not invent a second UI in this increment. Toolbar action remains the open gesture.
4. **Managed Chrome / Edge.** Unpacked extensions are often blocked by enterprise policy. Point IT at an allowlist / forcelist for this extension id once packed for internal distribution. Do not invent GPO XML in this increment. No Web Store listing.
5. **Permission justification table** (copy into the README; Blackhat reviews this table):

| Manifest entry | Why Increment-001 needs it | Why not broader |
| --- | --- | --- |
| `host_permissions`: `https://app.suno.tech/*` | Declared content script on the locked Suno **app** origin | Not `<all_urls>`. Not `https://*.suno.tech/*`. Not `https://prod.suno.tech/*` (API). |
| `content_scripts.matches`: same origin | Observe URL + visible chrome for classification | Static match only. No `scripting` permission. |
| `sidePanel` | Debug sidecar beside the page, not on it | Not an injected overlay. Not a `tabs` crawl. |
| `action` **key** (not a permission; only if a toolbar click is the open gesture) | User gesture for `sidePanel.open` | No popup product UI. |
| **Not** `cookies` | Session class does not need the cookie jar | Would be credential theft. |
| **Not** `storage` | Nothing to persist | Would become a PHI store. |
| **Not** `tabs` | Content-script `sender.tab` is enough | Would read unrelated tab URLs. |
| **Not** `scripting` | Manifest `content_scripts` is enough | Would allow arbitrary inject. |
| **Not** `webRequest` / `declarativeNetRequest` | We do not intercept Suno traffic | Would see tokens and PHI payloads. |
| **Not** `identity` | No Quiver OAuth | Out of increment. |
| **Not** `debugger` | No. | |
| **Not** clipboard / `nativeMessaging` | No. | |

---

## 6. Seams and Done-when tests (no Quiver API)

Design the rules as pure functions so tests do not load Chrome and do not call Quiver ([R10.6](../../docs/dev/engineering-standards.md)).

| Seam | Input | Output |
| --- | --- | --- |
| `classifyOrigin` | URL string | `{ ok, reason }` — `ok` only for `https://app.suno.tech` |
| `classifySession` | URL + `SessionSignals` (login chrome / app chrome booleans) | `signed_out` \| `signed_in` \| `unknown` |
| `classifyPage` | URL + optional `PageSignals` | page class |
| `extractIdentity` | `IdentitySignals` (optional strings already visible) | `{ staff, practice } \| not_observed` |

The content script is an adapter: query the live DOM, fill the signal structs, send them. Tests never import `chrome`.

**Done when** (Increment-001 implementation PR, not this plan PR):

1. Chrome unpacked load on `https://app.suno.tech/login` shows SPIKE + `signed_out` + `login`.
2. Same build on a non-Suno origin does not enable the side panel; `classifyOrigin` is false.
3. After a live sign-in, panel shows `signed_in` and a page class that matches the tab (or `unknown` if the live pass has not yet named that path).
4. Identity is either observed chrome or `not_observed`. Never a fabricated name.
5. Unit tests (Vitest, synthetic fixtures, fake ids only) would have **failed** before the classifier existed ([R10.1](../../docs/dev/engineering-standards.md)):
   - `https://app.suno.tech/login` → origin ok, `signed_out`, `login`
   - `https://prod.suno.tech/...` → origin **not** ok (API host is not the app)
   - `https://example.com/` → origin not ok
   - candidate patient URL → `patient_detail` once the live pass confirms the path; until then the test encodes the hypothesis in a named fixture and the implementation must not silently match other hosts
   - candidate visit URL → `visit_detail` on the same terms
   - scheduler: **no URL test until the live pass**. Do not assert a guessed path.
   - fixture with no identity signals → `not_observed`
   - login chrome visible even if path is odd → `signed_out` (negative: do not call this `signed_in`)
6. No test reads `_sandbox/` or `_localdata/` ([R9.9](../../docs/dev/engineering-standards.md)).
7. README contains the permission table.
8. `git grep` over `extensions/suno-sidecar` finds no `api-client`, no Cognito, no `chrome.cookies`, no `prod.suno.tech`, no `<all_urls>`.

CI: Increment-001 does **not** add a ci-pr job. Run `pnpm test` inside `extensions/suno-sidecar` locally (and in the implementation PR description). Wiring turbo is a graduation step.

---

## 7. Attack surface

**What the extension can see:** whatever the signed-in clinician already sees on `app.suno.tech`, plus URL path. That includes PHI on patient and visit pages.

**What Increment-001 is allowed to do with that:** classify page and session; optionally copy **staff** display name and **practice** label that are already in page chrome; show those in the side panel.

**What it must not do:** persist PHI; send PHI (or anything) to Quiver or any other origin; log patient identifiers; read cookies or credentials; intercept requests; inject into other origins; overlay the EHR; open a Web Store distribution path.

```mermaid
flowchart TB
  subgraph allowed [Allowed]
    url["URL on app.suno.tech"]
    chrome["Visible staff / practice chrome"]
    panel["Side panel classification"]
  end
  subgraph forbidden [Forbidden]
    cookies["Cookies / tokens / MFA"]
    quiver["Quiver API / OAuth"]
    overlay["Suno overlay"]
    store["Web Store"]
    persist["chrome.storage of PHI"]
    apiHost["prod.suno.tech"]
  end
  url --> panel
  chrome --> panel
  cookies -.-> panel
  quiver -.-> panel
```

Dashed edges are refusals, not data flow.

Blackhat review gate (before build): the permission table, isolated-vs-MAIN world, and the rule that raw ehr ids stay out of the panel.

---

## 8. Decision ledger

Silent calls, **least-confident first**. Implementation must not fill these with guesses. Discover on a live `app.suno.tech` session, or leave `unknown` / `not_observed`.

1. **Scheduler URL and DOM.** No path exists in this repo. A `/scheduler` guess would be invented product. Live pass only. Until then the page class stays `unknown` on that tab, or `other` with a recorded real path after the pass.
2. **Signed-in chrome fingerprint.** We have the login URL, not the post-login selectors. Class names, avatars, nav landmarks, and React roots are unknown. A wrong selector becomes a false `signed_in`. Record selectors from a live session; commit only synthetic stand-ins.
3. **Whether staff / practice identity is in the DOM at all.** It may live only in HttpOnly session state. Then `not_observed` is the correct Increment-001 answer. Do not “fix” that by reading cookies.
4. **MAIN-world probe.** Isolated world cannot see page `window` stores. If identity exists only as a JS object and never in the DOM, a `world: "MAIN"` script could read it — and could also collide with Suno’s own JS. Default: **no MAIN world**. Add it only after Blackhat agrees and a live session proves the isolated-world path is empty. The probe must not hook auth, `fetch`, or password fields.
5. **Patient and visit URL shapes.** `/patients/{ehrId}/` and `/patients/{ehrId}/appointments/{visitEhrId}` are **candidates** from [`.cursor/plans/current_month_performance_5c4a9d91.plan.md`](current_month_performance_5c4a9d91.plan.md) (Suno deep-link plan; `suno.appBaseUrl` is not in shipped code yet). Confirm on a live session. If the live app uses different slugs, believe the live app. Still only `app.suno.tech`.
6. **SPA navigation signal.** Path-based vs hash-based vs fully virtual. Deep-link candidates suggest paths. Still confirm that `pathname` updates without reload, and wire the observer to that.
7. **Login path variants.** Mark locked `https://app.suno.tech/login`. Trailing slash, query (`?next=`), and SSO bounce URLs are unknown. Treat those as signed-out only after a live look. Do not add extra hosts for an IdP.
8. **Raw ehr id in the panel.** Default no. Page class is enough. Revisit only if Blackhat says the identifier is acceptable for a spike.
9. **`tabs` permission.** Default no. Revisit only if `sender.tab.id` is insufficient for `sidePanel.setOptions` on a real Chrome build (unexpected). Do not add `tabs` “for convenience.”
10. **Edge side-panel parity.** Chromium 114+ should expose `chrome.sidePanel`. Corporate Edge skins sometimes hide it. README tells the tester to record what they see. Do not build an injected dock as a silent fallback.
11. **Bundler.** Prefer no bundler if MV3 will load plain compiled JS from `dist/` or `src/`. Add a local Vite/esbuild only if Chrome refuses the TS/module shape. Do not add that toolchain to the root workspace in this increment.
12. **ADR now vs later.** No ADR in Increment-001. Revisit when the sidecar calls Quiver, persists state, or moves to `apps/`.

---

## 9. Implementation order (after Bob + Blackhat, not this PR)

1. Create `extensions/suno-sidecar` with manifest + empty panel + README permission table. Load unpacked. Confirm it appears only on `app.suno.tech`.
2. Land `classifyOrigin` / `classifySession` / `classifyPage` / `extractIdentity` with the login URL and negative-origin tests. No live fingerprints yet.
3. Live pass on a real signed-in session. Write redacted notes into the implementation PR (selectors, paths). Update fixtures. Add scheduler only if seen.
4. Wire content script → service worker → panel. SPIKE banner. No `fetch`.
5. Run local Vitest. Paste results on the implementation PR. Do not change `ci-pr.yml`.
6. Stop. Later increments (overlay, Quiver OAuth, PHI reconcile) are other plans.

---

## 10. Review routing

| Reviewer | Reads | Blocks build if |
| --- | --- | --- |
| Bob (craft) | Path choice, panel-as-side-panel, seams, Done-when tests, “no overlay” | Classifier is not a pure seam, or tests need live Suno / Quiver |
| Blackhat (permissions / PHI) | Permission table, isolated-vs-MAIN, cookie ban, ehr-id display default, no persistence | Any extra permission, any host beyond `app.suno.tech`, any path that stores or exfiltrates PHI |
| Mark | Merge of this plan branch; merge of any later implementation branch | — |

This PR is plan-only. No extension source. No merge to `master` by the agent.
