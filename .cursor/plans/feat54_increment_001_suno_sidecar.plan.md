---
name: FEAT-54 Increment-001 Suno sidecar spike
overview: "Plan only. MV3 Chrome-first sidecar that detects Suno on origin https://app.suno.tech, classifies signed-in vs signed-out without reading cookies/passwords/MFA, best-effort staff/practice identity from page-exposed DOM/JS, page classes (scheduler, patient detail, visit detail, plus others as discovered), and an in-tab floating debug panel injected by the content script (Mark-locked visible sidecar). Chrome sidePanel is an optional later path, not the spike UI. No Quiver OAuth, product overlay, PHI API calls, or Web Store. Code lives outside ci-pr apps."
todos:
  - id: path-and-ci-isolation
    content: "Create extensions/suno-sidecar outside the pnpm apps/* workspace so ci-pr turbo (lint/typecheck/build/test) and deploy-test do not pick it up. Own package.json; do not add extensions/* to pnpm-workspace.yaml in this increment."
    status: pending
  - id: mv3-manifest
    content: "MV3 manifest locked to host_permissions + content_scripts matches https://app.suno.tech/* only. Increment-001 permissions array is empty — no sidePanel, cookies, storage, tabs, scripting, webRequest, identity, debugger, clipboard, nativeMessaging, or <all_urls>. Chrome sidePanel is a later optional path, not declared now."
    status: pending
  - id: classify-seams
    content: "Pure functions (no chrome, no fetch) for origin / session class / page class / best-effort identity. Content script maps live DOM+URL into signals and mounts the floating panel. Isolated world first; MAIN-world probe only if a live session proves identity is JS-only."
    status: pending
  - id: sidecar-panel
    content: "In-tab floating panel injected by the content script on app.suno.tech (next to the EHR UI), with a visible SPIKE / not-for-PHI-sharing banner. Renders session class, page class, identity-or-not-observed. Not chrome.sidePanel. Not a product overlay. No Quiver network."
    status: pending
  - id: live-fingerprint-pass
    content: "On a signed-in app.suno.tech session, record URL patterns and DOM/JS fingerprints for login, scheduler, patient detail, visit detail, and any other classes. Also record a dock that sits next to EHR chrome without covering login/MFA. Do not invent hosts or scheduler paths. Commit only redacted synthetic fixtures (R9.9)."
    status: pending
  - id: corporate-readme
    content: "Unpacked-install README (Chrome first, Edge notes) plus the Blackhat permission-justification table. Note chrome.sidePanel as an optional later path. Corporate allowlist note only — no Web Store."
    status: pending
  - id: done-when-tests
    content: "Vitest on the classify seams and panel-mount helper with synthetic fixtures. Prove each panel state without Quiver API or live Suno. Negative cases for wrong origin, login URL, missing identity, and banner present."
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

**Increment-001 is a local observer.** It classifies the page the clinician already has open and shows that classification in a **visible in-tab** debug sidecar. It is not a Quiver client.

The [`AGENTS.md`](../../AGENTS.md) done bar (types → route → `api-client` → UI → `updocs` → PHI audit) does **not** apply: there is no Quiver resource, guard, slug, or operator-doc page in this increment. [`docs/dev/engineering-standards.md`](../../docs/dev/engineering-standards.md) **R10** still applies to the classifier and the panel-mount helper. Identity / PHI hard lines in `AGENTS.md` still apply to anything the panel displays or stores.

```mermaid
flowchart LR
  sunoPage["app.suno.tech tab"]
  content["Content script isolated world"]
  classify["Pure classify seams"]
  panel["In-tab floating panel + SPIKE banner"]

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

- Chromium Manifest V3 extension, **Chrome first**, Edge notes in the README.
- Detect that the active tab origin is exactly `https://app.suno.tech`.
- Classify **signed-in vs signed-out** without stealing cookies, passwords, or MFA.
- **Best-effort** staff identity and practice name from DOM or page JS **already exposed** to the page. Absence is a valid result (`not_observed`).
- Page classes: **scheduler**, **patient detail**, **visit detail**, plus any others a live session actually shows. Login is its own class. Everything else is `other` or `unknown`, never a guessed product name.
- **Visible sidecar (Mark lock):** an in-tab floating panel injected by the content script on `app.suno.tech`, sitting next to the EHR UI, with a permanent **SPIKE / not-for-PHI-sharing** banner.
- Corporate **Load unpacked** README, Edge notes, and a permission-justification table for Blackhat.
- Seams and Done-when tests that prove panel state **without** the Quiver API and without CI talking to Suno.

### Out of scope (will not touch)

| Forbidden | Why it is out |
| --- | --- |
| Quiver OAuth / Cognito / `packages/api-client` | Increment-001 is not a Quiver client. [`planning/context/system-architecture.md`](../../planning/context/system-architecture.md) “Chrome extension = client of the same REST API” is a later increment. |
| Product overlay | Quiver workflow chrome, chart actions, or PHI-reconcile UI painted over Suno. The spike floating panel is a debug sidecar with a SPIKE banner, not that product. |
| Chrome `sidePanel` / extension pane as the spike UI | Mark locked a **visible in-tab** sidecar. `sidePanel` is an optional later path only. Do not declare the permission in Increment-001. |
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
| ADR in `docs/adr/` | Spike. Write an ADR when a later increment becomes a Quiver client, persists anything, or adopts `sidePanel`. R0.5 is recorded in the decision ledger below. |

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
- **Graduation (later increment, not this one):** when the sidecar becomes a Quiver API client, move or re-home it as `apps/suno-sidecar`, add lint / typecheck / build / test scripts that pass, join the workspace, and reuse `@quiver/types` + `@quiver/api-client`. Record that move in an ADR. Adopting `chrome.sidePanel` as a second surface is the same later bucket.

Proposed tree (implementation follow-up only; **do not create these files in the plan PR**):

```text
extensions/suno-sidecar/
  README.md                 # unpacked install, Edge notes, permission table
  manifest.json             # MV3, origin-locked; no sidePanel
  package.json              # private; not a workspace member
  tsconfig.json
  vitest.config.ts
  src/
    content.ts              # isolated-world observer + panel mount
    classify.ts             # origin / session / page / identity — no chrome, no fetch
    panel.ts                # Shadow-DOM host + SPIKE banner + state render
    types.ts
  tests/
    classify.test.ts
    panel.test.ts           # banner + state on a jsdom document
    fixtures/               # synthetic HTML + URLs; fake ids only (R9.9)
```

No `side_panel` HTML page. No `background` service worker unless a later path needs one. Increment-001 can be content-script-only.

---

## 3. MV3 shape (Chrome first)

### Manifest locks

- `manifest_version`: 3
- `host_permissions`: `["https://app.suno.tech/*"]` only
- `content_scripts[0].matches`: `["https://app.suno.tech/*"]` only
- `content_scripts[0].run_at`: `document_idle` (rendered chrome, not a blank shell)
- `content_scripts[0].world`: default **ISOLATED** (see ledger item on MAIN world)
- `permissions`: **omit** (empty). The floating panel does not need `sidePanel`, `tabs`, or `scripting`.
- Do **not** declare `side_panel`, `action` popup, or a service worker in this increment.
- Do **not** declare `optional_host_permissions` for other hosts
- Do **not** declare `cookies`, `storage`, `tabs`, `scripting`, `webRequest`, `identity`, `debugger`, clipboard, or `nativeMessaging`

A static `content_scripts` match is enough to read the Suno tab and inject the host node. The generic “panel needs `tabs` + `scripting` + `<all_urls>`” pattern is for extensions that inject on demand from browser chrome. We do not do that. Declaring `tabs` would expose URLs of unrelated tabs. Declaring `scripting` would allow arbitrary inject. Declaring `sidePanel` would add a permission for a UI we are not shipping. All three are refused in Increment-001.

The classifier re-checks origin so tests do not depend on Chrome. The content-script match is the install-time gate; `classifyOrigin` is the logic gate.

### Visible sidecar is the in-tab floating panel (Mark lock)

The Increment-001 UI is a **content-script-injected floating panel** on `https://app.suno.tech`, next to the EHR UI, so a reviewer can see classification **in the same tab** as Suno.

Craft constraints (Bob):

- One host element, stable id, attached to `document.documentElement` or `body` — not inserted into Suno’s React root if a live pass shows that breaks the tree.
- **Open Shadow DOM** for the panel chrome so our CSS does not restyle Suno and Suno’s CSS does not restyle the banner.
- Dock **next to** the EHR (default hypothesis: right-edge rail, modest width). Not a modal. Not a full-viewport wash. Not covering the login form, password field, or MFA widgets.
- Collapse / dismiss on the host is allowed; the SPIKE / not-for-PHI-sharing banner stays visible whenever the panel is open.
- Re-render on SPA navigation. Do not leak a second host if the script re-runs.

This is a **debug sidecar**, not a product overlay. Product overlay (Quiver actions on the chart, PHI reconcile, branded EHR chrome) stays out of scope.

### Chrome `sidePanel` — optional later path

Document in the README, do not build:

- `chrome.sidePanel` (Chrome / Edge 114+) is a browser-chrome pane beside the tab. It does not mutate Suno DOM. It is also easy to miss during a spike review, which is why Mark locked the in-tab panel.
- A later increment may add `permissions: ["sidePanel"]` and an extension page that renders the **same** `{ originOk, session, page, identity }` model. That is a second surface, not a replacement for the visible sidecar unless Mark re-locks.
- Do not implement `sidePanel` as a silent fallback in Increment-001.

### Session class, without stealing the session

Never: `document.cookie`, `chrome.cookies`, password `input` values, OTP/MFA field values, network sniffing, or token storage.

Signed-out is true when any of these hold:

1. Path is the locked login URL (`/login` or a prefix of it — confirm trailing-slash / query behavior on a live session).
2. Visible login chrome is present (selector **discovered live**; tests use a fixture, not a guessed class name).

Signed-in is true when origin matches **and** login is not showing **and** signed-in chrome is present (selector **discovered live**).

Otherwise `unknown`. A mid-session expiry that has not yet redirected to `/login` may stay `signed_in` until Suno navigates. Document that as a spike limitation, do not paper over it by reading cookies.

On the login page the floating panel must sit **clear of** the form (ledger). Classification still runs.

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

Suno is almost certainly a client-routed SPA. The content script must observe `pathname` changes (`navigation` events and/or `popstate` / `MutationObserver`) and refresh the floating panel. Do not assume a full reload.

---

## 4. Sidecar / debug panel

The panel is **in the tab**, created by the content script, visible next to Suno.

Visible on every open render:

- **SPIKE / not-for-PHI-sharing** banner (unmissable). Copy states this is FEAT-54 Increment-001, a spike, **not for sharing PHI**, not a production overlay, and that it does not call Quiver.
- Origin check: `app.suno.tech` / inactive (inactive means the script should not have mounted — defensive).
- Session class: `signed_out` | `signed_in` | `unknown`.
- Page class: `login` | `scheduler` | `patient_detail` | `visit_detail` | `other` | `unknown`.
- Identity: staff display name and practice label, or `not_observed`.
- Empty / loading / error: “classifying…,” “classification failed.” No happy-path-only panel.

The panel consumes `{ originOk, session, page, identity }` **in-process** from the classify seams. It does not `fetch`. It does not need a service worker. It does not log patient fields (`console.log` of names, DOB, notes, or ehr ids is a PHI leak into local logs). Staff display name already visible in Suno chrome may appear in the panel; do not add it to `console`.

---

## 5. Corporate README (implementation follow-up)

`extensions/suno-sidecar/README.md` is the install surface. It is not operator-docs.

Must include:

1. **Chrome unpacked (primary).** `chrome://extensions` → Developer mode → Load unpacked → select `extensions/suno-sidecar` (or its build output if a bundler is required). Open `https://app.suno.tech/login`. Expect an **in-tab** floating panel with the SPIKE / not-for-PHI-sharing banner + `signed_out` + `login`, next to the login UI, not covering the password field.
2. **Signed-in check.** After a real clinician login, expect the same in-tab panel showing `signed_in` and a page class. Identity may be `not_observed`.
3. **Edge notes.** Same MV3 package. `edge://extensions` → Developer mode → Load unpacked. The spike UI is the in-tab panel, so Edge’s sidebar / `chrome.sidePanel` support does not gate Increment-001. If a managed browser strips content scripts on that origin, say so after a real check.
4. **Managed Chrome / Edge.** Unpacked extensions are often blocked by enterprise policy. Point IT at an allowlist / forcelist for this extension id once packed for internal distribution. Do not invent GPO XML in this increment. No Web Store listing.
5. **Later path (not this increment):** Chrome / Edge `sidePanel` could render the same classification model in browser chrome. That needs a new permission and a Mark re-lock. Do not ship it in the spike.
6. **Permission justification table** (copy into the README; Blackhat reviews this table):

| Manifest entry | Why Increment-001 needs it | Why not broader |
| --- | --- | --- |
| `host_permissions`: `https://app.suno.tech/*` | Declared content script on the locked Suno **app** origin | Not `<all_urls>`. Not `https://*.suno.tech/*`. Not `https://prod.suno.tech/*` (API). |
| `content_scripts.matches`: same origin | Observe URL + visible chrome; mount the in-tab floating panel | Static match only. No `scripting` permission. |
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

---

## 6. Seams and Done-when tests (no Quiver API)

Design the rules as pure functions so tests do not load Chrome and do not call Quiver ([R10.6](../../docs/dev/engineering-standards.md)).

| Seam | Input | Output |
| --- | --- | --- |
| `classifyOrigin` | URL string | `{ ok, reason }` — `ok` only for `https://app.suno.tech` |
| `classifySession` | URL + `SessionSignals` (login chrome / app chrome booleans) | `signed_out` \| `signed_in` \| `unknown` |
| `classifyPage` | URL + optional `PageSignals` | page class |
| `extractIdentity` | `IdentitySignals` (optional strings already visible) | `{ staff, practice } \| not_observed` |
| `mountSpikePanel` | `Document` + classification state | Host + shadow root showing banner + fields |

The content script is an adapter: query the live DOM, fill the signal structs, mount or update the panel. Tests never import `chrome`. Panel tests use jsdom (or the repo’s existing happy-dom/jsdom stack) and a synthetic document.

**Done when** (Increment-001 implementation PR, not this plan PR):

1. Chrome unpacked load on `https://app.suno.tech/login` shows the **in-tab** floating panel with SPIKE / not-for-PHI-sharing + `signed_out` + `login`, not covering the password field.
2. Same build on a non-Suno origin injects nothing (`content_scripts` match fails); `classifyOrigin` is false.
3. After a live sign-in, the in-tab panel shows `signed_in` and a page class that matches the tab (or `unknown` if the live pass has not yet named that path).
4. Identity is either observed chrome or `not_observed`. Never a fabricated name.
5. Unit tests (Vitest, synthetic fixtures, fake ids only) would have **failed** before the classifier / mount helper existed ([R10.1](../../docs/dev/engineering-standards.md)):
   - `https://app.suno.tech/login` → origin ok, `signed_out`, `login`
   - `https://prod.suno.tech/...` → origin **not** ok (API host is not the app)
   - `https://example.com/` → origin not ok
   - candidate patient URL → `patient_detail` once the live pass confirms the path; until then the test encodes the hypothesis in a named fixture and the implementation must not silently match other hosts
   - candidate visit URL → `visit_detail` on the same terms
   - scheduler: **no URL test until the live pass**. Do not assert a guessed path.
   - fixture with no identity signals → `not_observed`
   - login chrome visible even if path is odd → `signed_out` (negative: do not call this `signed_in`)
   - `mountSpikePanel` on a synthetic document → exactly one host; banner text includes **SPIKE** and **not for** / **not-for-PHI-sharing**; fields match the supplied state; a second mount does not duplicate the host
6. No test reads `_sandbox/` or `_localdata/` ([R9.9](../../docs/dev/engineering-standards.md)).
7. README contains the permission table and names `sidePanel` as a later path only.
8. `git grep` over `extensions/suno-sidecar` finds no `api-client`, no Cognito, no `chrome.cookies`, no `chrome.sidePanel`, no `prod.suno.tech`, no `<all_urls>`.

CI: Increment-001 does **not** add a ci-pr job. Run `pnpm test` inside `extensions/suno-sidecar` locally (and in the implementation PR description). Wiring turbo is a graduation step.

---

## 7. Attack surface

**What the extension can see:** whatever the signed-in clinician already sees on `app.suno.tech`, plus URL path. That includes PHI on patient and visit pages.

**What Increment-001 is allowed to do with that:** classify page and session; optionally copy **staff** display name and **practice** label that are already in page chrome; show those in the in-tab floating panel.

**What it must not do:** persist PHI; send PHI (or anything) to Quiver or any other origin; log patient identifiers; read cookies or credentials; intercept requests; inject into other origins; ship a product overlay; open a Web Store distribution path.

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
  end
  url --> panel
  chrome --> panel
  cookies -.-> panel
  quiver -.-> panel
```

Dashed edges are refusals, not data flow.

Blackhat review gate (before build): the permission table (including **not** `sidePanel`), isolated-vs-MAIN world, Shadow-DOM host rules, and the rule that raw ehr ids stay out of the panel.

---

## 8. Decision ledger

Silent calls, **least-confident first**. Implementation must not fill these with guesses. Discover on a live `app.suno.tech` session, or leave `unknown` / `not_observed`.

1. **Scheduler URL and DOM.** No path exists in this repo. A `/scheduler` guess would be invented product. Live pass only. Until then the page class stays `unknown` on that tab, or `other` with a recorded real path after the pass.
2. **Dock that sits next to the EHR without covering login/MFA or primary chart.** Default hypothesis is a right-edge rail. Suno may already own that edge (nav, chat, a native rail). A live pass must pick a rectangle that does not cover password/MFA or the appointment canvas. If every edge collides, shrink; do not become a modal.
3. **z-index vs Suno dialogs.** A floating host can sit above or below Suno modals. Prefer *below* blocking dialogs and *above* the page background. Confirm live. Do not use an extreme `z-index` that traps focus over MFA.
4. **Signed-in chrome fingerprint.** We have the login URL, not the post-login selectors. Class names, avatars, nav landmarks, and React roots are unknown. A wrong selector becomes a false `signed_in`. Record selectors from a live session; commit only synthetic stand-ins.
5. **Whether staff / practice identity is in the DOM at all.** It may live only in HttpOnly session state. Then `not_observed` is the correct Increment-001 answer. Do not “fix” that by reading cookies.
6. **MAIN-world probe.** Isolated world cannot see page `window` stores. If identity exists only as a JS object and never in the DOM, a `world: "MAIN"` script could read it — and could also collide with Suno’s own JS. Default: **no MAIN world**. Add it only after Blackhat agrees and a live session proves the isolated-world path is empty. The probe must not hook auth, `fetch`, or password fields.
7. **Attach target.** `document.documentElement` vs `body` vs a non-React landmark. Attaching inside Suno’s React root can get the host wiped on re-render. Discover live; tests use a bare document.
8. **Patient and visit URL shapes.** `/patients/{ehrId}/` and `/patients/{ehrId}/appointments/{visitEhrId}` are **candidates** from [`.cursor/plans/current_month_performance_5c4a9d91.plan.md`](current_month_performance_5c4a9d91.plan.md) (Suno deep-link plan; `suno.appBaseUrl` is not in shipped code yet). Confirm on a live session. If the live app uses different slugs, believe the live app. Still only `app.suno.tech`.
9. **SPA navigation signal.** Path-based vs hash-based vs fully virtual. Deep-link candidates suggest paths. Still confirm that `pathname` updates without reload, and refresh the panel on that signal.
10. **Login path variants.** Mark locked `https://app.suno.tech/login`. Trailing slash, query (`?next=`), and SSO bounce URLs are unknown. Treat those as signed-out only after a live look. Do not add extra hosts for an IdP.
11. **Raw ehr id in the panel.** Default no. Page class is enough. Revisit only if Blackhat says the identifier is acceptable for a spike.
12. **Shadow DOM vs plain div.** Default **open Shadow DOM** for style isolation. Revisit only if a live pass shows Suno or the corporate browser breaking closed/open shadow. Do not skip isolation to “make CSS easier.”
13. **Background service worker.** Default **none** in Increment-001. Revisit if a later `sidePanel` path needs a hub.
14. **Bundler.** Prefer no bundler if MV3 will load plain compiled JS from `dist/` or `src/`. Add a local Vite/esbuild only if Chrome refuses the TS/module shape. Do not add that toolchain to the root workspace in this increment.
15. **ADR now vs later.** No ADR in Increment-001. Revisit when the sidecar calls Quiver, persists state, moves to `apps/`, or adopts `sidePanel`.

---

## 9. Implementation order (after Bob + Blackhat, not this PR)

1. Create `extensions/suno-sidecar` with manifest (no `sidePanel`) + `mountSpikePanel` + README permission table. Load unpacked. Confirm the in-tab panel appears only on `app.suno.tech` and shows the SPIKE / not-for-PHI-sharing banner.
2. Land `classifyOrigin` / `classifySession` / `classifyPage` / `extractIdentity` with the login URL and negative-origin tests. No live fingerprints yet.
3. Live pass on a real signed-in session. Write redacted notes into the implementation PR (selectors, paths, dock rectangle). Update fixtures. Add scheduler only if seen.
4. Wire content script → classify → in-tab panel update on SPA navigation. No `fetch`. No `chrome.sidePanel`.
5. Run local Vitest. Paste results on the implementation PR. Do not change `ci-pr.yml`.
6. Stop. Later increments (product overlay, Quiver OAuth, PHI reconcile, optional `sidePanel` surface) are other plans.

---

## 10. Review routing

| Reviewer | Reads | Blocks build if |
| --- | --- | --- |
| Bob (craft) | Path choice, in-tab floating panel + Shadow DOM, seams, Done-when tests, banner copy | Classifier is not a pure seam, tests need live Suno / Quiver, or the panel is a modal / product overlay |
| Blackhat (permissions / PHI) | Permission table (no `sidePanel`), isolated-vs-MAIN, cookie ban, host-node rules, ehr-id display default, no persistence, banner = not-for-PHI-sharing | Any extra permission, any host beyond `app.suno.tech`, any path that stores or exfiltrates PHI, panel covering password/MFA |
| Mark | Merge of this plan branch; merge of any later implementation branch; visible-sidecar lock | Spike UI implemented as Chrome `sidePanel` instead of the in-tab panel |

This PR is plan-only. No extension source. No merge to `master` by the agent.
