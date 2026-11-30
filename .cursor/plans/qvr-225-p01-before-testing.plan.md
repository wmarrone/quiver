---
name: QVR-225 Arrow Care P01 Before testing
overview: Register the first production patient-facing Arrow Care presenter canvas (P01 — Before testing, key 'p01-before-testing') as an addition-only PresentableScreen plug-in in its own module under packages/care-presenter/src/careScreens/p01BeforeTesting/, registered with one entry in CARE_SCREENS (packages/care-presenter/src/screens.ts), styled strictly with wall/wallStyles.ts constants and the dark wall palette, plus full AC1–AC5 tests (including the preserved contract.test.ts isTestScreen invariant and wall-payload allowlist test). Plan on single-PR branch qvr-225; implementation follows on this same branch after review clearance.
todos:
  - id: open-questions
    content: 'Resolve plan review open questions Q1 (Flo copy confirmation on non-verbatim fields & minute-drop fallback), Q2 (Bob PresenterStatusPanel whitespace vs zero apps/web production edits), and Q3 (Bob/Blackhat operator-doc sync + pnpm updocs)'
    status: pending
  - id: p01-module-and-registration
    content: 'Slice 1 (packages/care-presenter): add packages/care-presenter/src/careScreens/p01BeforeTesting/{P01BeforeTestingView.tsx,index.ts} styled strictly with wall/wallStyles.ts + dark wall palette and single-line EXPECTATION_COPY constant; register p01BeforeTestingScreen as the single new entry in CARE_SCREENS (packages/care-presenter/src/screens.ts)'
    status: pending
  - id: package-and-contract-tests
    content: 'Slice 2 (packages/care-presenter tests): update contract.test.ts:40 preserving the no-isTestScreen invariant when includeTestScreens is false (AC2); add p01BeforeTesting.test.tsx covering AC1, AC2, AC4 wall-payload allowlist, AC5 providerNotes hygiene, NotReady fallback, and readability/a11y constraints'
    status: pending
  - id: presenter-and-api-tests
    content: 'Slice 3 (apps/web + apps/api tests): add p01BeforeTesting.presenter.test.tsx exercising PresenterProvider + PresenterView bridged to real WallApp (AC3, AC5); extend carePresenterSessions.routes.test.ts and carePresenterStore.integration.test.ts to verify p01-before-testing (isTestScreen: false) recording and feature/PHI denial checks (AC3)'
    status: pending
  - id: docs-and-verification
    content: 'Slice 4 (docs & verification): if Q3 confirmed, update docs/care-presenter-architecture.md and docs/care-presenter-operations.md and run pnpm updocs; run lint, typecheck, format:check, unit/integration tests, and web+care builds'
    status: pending
isProject: false
---

# QVR-225: Arrow Care P01 — Before testing (Explain how hearing will be measured)

This file is the build plan for **QVR-225** under the single-branch, single-draft-PR flow (Nov 18 process). This first commit on branch `qvr-225` touches **only** `.cursor/plans/qvr-225-p01-before-testing.plan.md` and writes no code, test, or doc changes outside `.cursor/plans/`. Code, tests, and operator-doc updates land later on this same branch and PR only after Crazy Uncle Bob, Blackhat, and Flo clear this plan (or a human approves it) and Ford starts the build run. Implementation commits will not edit or delete this plan file.

- **Base commit (`master`):** `5690940351f21c76c2aac35c91f5348cf57e6ec9` (all `file:line` citations below were verified on this SHA).
- **Card copy `updatedAt`:** `2026-11-30T16:05:52.399Z` (`human:spec`, authored by Mark Gidman; agents plan from it and never rewrite it).
- **Research brief:** None in `docs/research/`; the attached card copy and spec verdicts are the brief.
- **PHI, clinical reference data, and compliance boundary:** No PHI, credentials, hostnames, ARNs, account IDs, env values, or raw log output appear in this plan, in tests, or in PR text. P01 is a static framing screen with zero clinical reference tables, zero calibration/scoring norms, and zero patient data; all test fixtures use invented synthetic data (R9.9, R10.7).

---

## Open questions (for LeBron / reviewers before build)

All settled Mark rulings (`enabled: true` in production; `FLO225-6` option (b) — no personal target before fitting, promise 1 verbatim `"One clear score, explained in plain language"`, neutral bullseye with no marked position; Flo owns the `patientSafe` sign-off; `appliesTo: []`; styling strictly via `wall/wallStyles.ts`; addition-only scope) are locked inputs and are **not** reopened below.

1. **Q1 (flagged for Flo — `patientSafe` confirmation on non-verbatim framing strings and minute-drop fallback):**
   The card locks the score ring caption, promise 1, and the 20–30 minute expectation line verbatim, while summarizing the wall heading, promises 2 and 3, the minute-omitted fallback, and the concise 12-dimension `providerNotes` talking points. This plan uses the card's exact phrases with zero added clinical claims:
   - **Wall `<h1>` heading:** `"Before testing"` (alternative: `"How we measure your hearing"`).
   - **Promise 2:** `"Your real-world listening goals"`
   - **Promise 3:** `"Tracked over time across 12 dimensions of hearing care"`
   - **One-line fallback if Megan instructs dropping the minute estimate (Card §5 / `FLO225-1`):** `"Testing is simple and painless, and we'll go through your results together right after."`
   - **Concise 12-dimension bullet in `providerNotes` (provider panel only, generic non-PHI copy):** `"Explain that today's testing gives one clear Speech Access Score tied to their listening goals, and that their Care Report tracks hearing care across 12 dimensions over time — without promising a personal target before fitting."`
   - **Ask:** Confirm these exact strings preserve your pre-approved `patientSafe` sign-off (`bd081d26`) and clinical intent, or provide exact replacement text before build.

2. **Q2 (flagged for Bob — `PresenterStatusPanel.tsx:96` whitespace handling vs zero `apps/web` production edits):**
   On `master` (`apps/web/src/features/presenter/PresenterStatusPanel.tsx:91-98`), `providerNotes` renders inside `<p>{providerNotes}</p>` without `whitespace-pre-line`, so `\n` characters collapse into spaces in the browser.
   - **Planned default:** Keep `apps/web/src/features/presenter/PresenterStatusPanel.tsx` **untouched** (zero production edits outside `packages/care-presenter`) and separate the three `providerNotes` bullets with `'• '` so they remain legible in inline paragraph flow. (Alternative: add `className="whitespace-pre-line"` on `PresenterStatusPanel.tsx:96` so each bullet renders on its own line.)
   - **Ask:** Confirm keeping `PresenterStatusPanel.tsx` untouched.

3. **Q3 (flagged for Bob and Blackhat — operator-doc sync in the implementation PR):**
   Because P01 ships with `enabled: true` in production (Mark ruling), two lines in the presenter operator docs will become stale on merge: `docs/care-presenter-architecture.md:3` ("It ships built-in test screens and no real Care screens") and `docs/care-presenter-operations.md:57` ("Until a real screen is turned on, the production build hides **Start display** completely"). Both files are in `apps/api/src/operatorDocs/manifest.ts:161-169`.
   - **Planned default:** Update those two paragraphs and run `pnpm updocs` in the implementation PR (`AGENTS.md` done bar #5), keeping zero doc edits in this plan-only commit and zero extra edits inside `packages/care-presenter` or `apps/care`.
   - **Ask:** Confirm that updating those two operator docs + `pnpm updocs` belongs in this implementation PR (or advise if operator-doc updates should be deferred to a separate doc pass).

---

## Settled inputs & WORK verdict traceability

Every numbered item from the latest spec verdicts and Mark's rulings (`uploads/verdicts.md`) is folded directly into this plan:

| Source | Item | How this plan addresses it |
| --- | --- | --- |
| **Bob spec R2 (`42356204`, OK)** | R1 item 1 — Styling seam (`wall/wallStyles.ts` only, no `@quiver/core-ui` or Tailwind) | `P01BeforeTestingView.tsx` imports only `WALL_BODY_PX`, `WALL_MIN_BODY_PX`, and `wallCenterStyle` from `../../wall/wallStyles`, uses dark wall palette inline `CSSProperties`, adds zero dependencies to `packages/care-presenter/package.json`, and is verified by `QVR-225-AC1` (zero `class` attributes) plus `apps/web` and `apps/care` builds. |
| **Bob spec R2 (`42356204`, OK)** | R1 item 2 — Addition-only plug-in & permanent key | P01 lives in `packages/care-presenter/src/careScreens/p01BeforeTesting/`; the only shared-file edit in `packages/care-presenter` is registering P01 in `CARE_SCREENS` (`src/screens.ts`). `contract.ts`, `order.ts`, `ScreenBody.tsx`, `wallStyles.ts`, `index.ts`, and `apps/care/**` stay unchanged. Permanent key `'p01-before-testing'` is locked with a comment and literal tests. |
| **Bob spec R2 (`42356204`, OK)** | Mark rulings (a) `enabled: true` in prod & (b) Flo owns `patientSafe` sign-off | P01 sets `enabled: true`, `patientSafe: true`, `isTestScreen: false`, `sortOrder: 10`, `appliesTo: []`. Flo's pre-approved `patientSafe` rule (`bd081d26`) is satisfied by Mark's ruling `581a56fc`. |
| **Blackhat spec R1 (`f0515731`, OK)** | Item 1 — `contract.test.ts:40` invariant | `packages/care-presenter/src/__tests__/contract.test.ts:40` is updated to assert both that `p01-before-testing` is present when `includeTestScreens: false` AND that zero `isTestScreen` entries appear (`prod.filter((s) => s.isTestScreen)` equals `[]`), preserving the AC-74 invariant (`QVR-225-AC2`). |
| **Blackhat spec R1 (`f0515731`, OK)** | Item 2 — Wall payload hygiene (`buildViewModel` exact key set, static `previewViewModel`) | `buildViewModel()` returns `{ readiness: 'ready' }` (exact 1-key allowlist `['readiness']`), ignoring `input.data` and `input.testSessionLabel`. `previewViewModel` is static `{ readiness: 'ready' }`. Locked by `QVR-225-AC4`. |
| **Blackhat spec R1 (`f0515731`, OK)** | Item 3 — Wall bundle imports whole registry; keep `providerNotes` generic | `providerNotes` contains strictly generic clinical guidance (zero patient-specific wording, zero templates, zero PHI) and is asserted never to appear in `postMessage` payloads or the wall DOM (`QVR-225-AC5`). |
| **Flo spec R1 (`16f21b04`) & R2 (`bd081d26`, OK on copy)** | `FLO225-1` — Expectation line (20–30 minutes, Megan confirms before merge) | Verbatim line placed in a single `EXPECTATION_COPY` constant so dropping the minute figure is a literal one-line edit with zero dead branches; Megan's confirmation is listed under **Left to a human** / **Human steps skipped**. |
| **Flo spec R1 (`16f21b04`) & R2 (`bd081d26`)** | `FLO225-2` — Unified score naming | Quiet/empty score ring captioned verbatim `"Your Speech Access Score: after testing"`, with zero numeric digits inside the ring. |
| **Flo spec R2 (`bd081d26`) + Mark ruling (`581a56fc`)** | `FLO225-6` / `FLO225-3` — Option (b): no personal target before fitting | Promise 1 reads verbatim `"One clear score, explained in plain language"`; bullseye is a neutral concentric-ring SVG with no marked position, dot, target band, or personal-target claim. Satisfies Flo's pre-approved `patientSafe` sign-off rule. |
| **Flo spec R1 (`16f21b04`) & R2 (`bd081d26`)** | `FLO225-4` & `FLO225-5` — Provider notes & `appliesTo: []` & 12 dimensions | `providerNotes` starts with the exact referral-hold check (`FLO225-4`), followed by the exact companion prompt (`FLO225-5`) and concise 12-dimension talking points; `appliesTo: []` applies to all visit types; Promise 3 states **12 dimensions** (never "8 dimensions"). |

---

## What exists today (`master` `5690940351f21c76c2aac35c91f5348cf57e6ec9`)

1. **Screen contract & filtering (`packages/care-presenter/src/contract.ts`):**
   - `ScreenInput` (`:19-24`) passes `{ data: unknown; testSessionLabel: string }`.
   - `ScreenViewModel` (`:26`) is `Record<string, unknown> & { readiness: CarePresenterReadiness }`.
   - `PresentableScreen` (`:36-69`) defines `key`, `name`, `description`, `previewViewModel`, `patientSafe`, `appliesTo`, `sortOrder`, `enabled`, `providerNotes`, `isTestScreen`, `readiness`, `buildViewModel`, `Render`, `NotReady`, optional `dataSource`, and optional `ProviderTools`.
   - `isPresentable(screen, { includeTestScreens })` (`:77-85`) enforces `!isTestScreen` when `includeTestScreens === false`, non-blank `name` and `description`, non-null `previewViewModel`, `patientSafe === true`, and `enabled === true`.
   - `listPresentable` (`:88-95`) sorts by `a.sortOrder - b.sortOrder || a.key.localeCompare(b.key)`. Because `'p01-before-testing'.localeCompare('test-a') < 0`, P01 (`sortOrder: 10`) sorts ahead of `test-a` (`testScreens.tsx:174`, `sortOrder: 10`) in non-prod environments too.
2. **Registry & environment switch (`packages/care-presenter/src/screens.ts`):**
   - `CARE_SCREENS` (`:8`) is `[]`.
   - `SCREEN_REGISTRY` (`:11`) merges `[...CARE_SCREENS, ...TEST_SCREENS]` and is already re-exported from `packages/care-presenter/src/index.ts:34`.
   - `includeTestScreensFor(appEnv)` (`:17-19`) returns `appEnv !== 'prod'`.
3. **Visit ordering (`packages/care-presenter/src/order.ts`):**
   - `suggestedOrder` (`:4-13`) includes any screen whose `appliesTo.length === 0` for every visit type (including `appointmentTypeKey === null`).
4. **Wall styling seam & layout bounds (`packages/care-presenter/src/wall/`):**
   - `packages/care-presenter/package.json:14-18` depends only on `@quiver/types`, `react`, and `react-dom` (no `@quiver/core-ui`, no Tailwind).
   - `packages/core-ui/src/styles/globals.css:9` has `@source "../**/*.{ts,tsx}";` — neither host app scans `packages/care-presenter` for Tailwind utility classes.
   - `wallStyles.ts:7-39` exports `WALL_BODY_PX = 28`, `WALL_MIN_BODY_PX = 24`, `wallRootStyle` (`background: '#0b2545'`, `color: '#ffffff'`, `fontSize: 28`, `lineHeight: 1.45`), `wallCenterStyle`, and `wallScreenStyle` (`flex: 1`, `padding: '32px 64px'`, `overflow: 'hidden'`).
   - `LiveFrame.tsx:16-45` renders `[data-testid="wall-patient-label"]` (`background: '#061a33'`, `padding: '8px 24px'`, `fontSize: 24`, `borderBottom: '2px solid #ffffff55'`, ~53 px height) above `[data-testid="wall-screen"]` (`wallScreenStyle`), leaving **~1152 × 603 px** usable inner canvas at `1280×720` and **~1792 × 963 px** at `1920×1080` with `overflow: 'hidden'`.
   - `ScreenBody.tsx:4-14` chooses `screen.Render` when `viewModel.readiness === 'ready'`, else `screen.NotReady`.
   - `WallApp.tsx:76-82` fails cleanly to neutral (`dispatch({ type: 'screenFailed' })`) if `findPresentable(registry, msg.screenKey, options)` is `null`.
5. **Host apps (`apps/care` and `apps/web`):**
   - `apps/care/src/main.tsx:8-18` and `apps/care/src/PresenterWall.tsx:25-30` mount `<WallApp registry={SCREEN_REGISTRY} includeTestScreens={includeTestScreensFor(import.meta.env.VITE_APP_ENV ?? 'dev')} />` on `/present`.
   - `apps/web/src/features/presenter/PresenterProvider.tsx:143-145` builds `screens` from `SCREEN_REGISTRY` via `presentableScreens`.
   - `apps/web/src/features/presenter/PresenterScreenList.tsx:11-35` renders each screen's `previewViewModel` inside a `1280×720` box (`background: '#0b2545'`, `color: '#ffffff'`, `fontSize: WALL_BODY_PX`, `padding: '32px 64px'`, `boxSizing: 'border-box'`) scaled by `0.22` (`281.6×158.4 px`).
   - `apps/web/src/features/presenter/PresenterStatusPanel.tsx:91-98` renders `live?.providerNotes` exclusively on the provider page inside `[data-testid="provider-notes"]`.
   - `apps/web/src/features/presenter/applyPresenterEffect.ts:61-77,122-141` sends `{ kind: 'shown', screenKey: screen.key, readiness, isTestScreen: screen.isTestScreen }` to `client.recordScreen(...)` and builds the wall `render` message using `screen.buildViewModel(input)` without `providerNotes`.
   - `apps/web/src/features/presenter/StartDisplayButton.tsx:61` checks `hasPresentableScreens()` (`presenterSettings.ts:27-29`); once P01 is registered with `enabled: true`, production builds automatically show **Start display** to eligible clinical users.
   - `apps/web/src/features/presenter/SessionSummary.tsx:39-42` resolves `'p01-before-testing'` to `'Before testing'` automatically via `SCREEN_REGISTRY`.
6. **API, schema, persistence, and sanitizer:**
   - `packages/types/src/schemas/carePresenter.ts:11` (`carePresenterScreenKeySchema`: `/^[a-z0-9][a-z0-9._-]{0,63}$/`) already validates `'p01-before-testing'`.
   - `apps/api/src/routes/cdr.ts:44-46,84-92` guards all presenter routes with `requireAnyFeature(d.dataSource, ['cdr.clinical-review.read', 'bullseye.viewer'])` + `requirePhiAccess()`.
   - `apps/api/src/entities/CarePresenterScreenShown.ts:13-53` stores `screen_key varchar(64)` and `is_test_screen boolean` in `care_presenter_screen_shown`.
   - `infra/ops/sanitize/classification-map.yaml:9083-9084` already classifies `care_presenter_screen_shown.screen_key`.
7. **Existing test affected on `master`:**
   - `packages/care-presenter/src/__tests__/contract.test.ts:40` asserts `expect(listPresentable(SCREEN_REGISTRY, { includeTestScreens: false })).toEqual([])` — breaks as expected when P01 joins `CARE_SCREENS`.
   - `packages/care-presenter/src/__tests__/config.test.ts:38-49` already asserts `prod.filter((s) => s.isTestScreen)` is `[]` and `prod` has length `CARE_SCREENS.length`, so it stays green.
   - `eslint.config.mjs:17` applies `@quiver/eslint-config/react` (including `react-refresh/only-export-components`, `packages/eslint-config/react.js:65`) to `packages/care-presenter/**/*.{ts,tsx}`. Separating P01's descriptor (`.ts`) from its React view components (`.tsx`) avoids the `react-refresh` warning that `testScreens.tsx:35` currently produces.

---

## Architecture, module layout & craft boundaries

### Why `src/careScreens/p01BeforeTesting/` (reference pattern for P02–P09)

- `packages/care-presenter/src/screens.ts` already occupies the `./screens` import path (`src/index.ts:34`, `__tests__/contract.test.ts:8`). Placing real Care screen plug-ins under `src/careScreens/<screenFolder>/` (mirroring the sibling `src/testScreens/` directory) avoids any `./screens` file-vs-directory resolution ambiguity.
- Splitting each screen module into a pure descriptor (`index.ts`) and a React-only view (`P01BeforeTestingView.tsx`) satisfies `react-refresh/only-export-components` with zero ESLint warnings, keeps `knip` clean (no unused exports), and keeps every file, component, and function well inside craft limits (file ≤ 500 lines, function ≤ 60 lines, React component ≤ 300 lines, cyclomatic complexity ≤ 15, R3.7).

### Files touched in the upcoming implementation PR

| File | New / Edit | Purpose |
| --- | --- | --- |
| `packages/care-presenter/src/careScreens/p01BeforeTesting/P01BeforeTestingView.tsx` | **New** (~200 lines) | Patient-wall `P01BeforeTestingRender` and `P01BeforeTestingNotReady` components plus unexported `QuietScoreRing`, `NeutralBullseyeIllustration`, and `PromiseList` subcomponents; inline `CSSProperties` derived strictly from `wall/wallStyles.ts` constants and dark wall palette; single-line `EXPECTATION_COPY` constant. |
| `packages/care-presenter/src/careScreens/p01BeforeTesting/index.ts` | **New** (~55 lines) | Pure `.ts` `PresentableScreen` descriptor (`p01BeforeTestingScreen`): metadata, `readiness`, `buildViewModel`, `previewViewModel`, `providerNotes`, `Render`, `NotReady`. |
| `packages/care-presenter/src/screens.ts` | **Edit** (only shared file in `packages/care-presenter`) | Import `p01BeforeTestingScreen` from `./careScreens/p01BeforeTesting` and add it as the single entry in `CARE_SCREENS`. |
| `packages/care-presenter/src/__tests__/contract.test.ts` | **Edit** | Update line 40 for AC2 while preserving the invariant that zero `isTestScreen` entries appear when `includeTestScreens: false`. |
| `packages/care-presenter/src/__tests__/p01BeforeTesting.test.tsx` | **New** | Unit & wall-render tests for AC1, AC2, AC4 (exact key allowlist, zero `providerNotes`/patient fields/invented score/target position, static `previewViewModel`), AC5 hygiene, `NotReady` fallback, and readability/a11y invariants. |
| `apps/web/src/features/presenter/__tests__/p01BeforeTesting.presenter.test.tsx` | **New** | End-to-end cross-window test mounting real `PresenterProvider` + `PresenterView` bridged via `postMessage` to real `WallApp` with `SCREEN_REGISTRY` and `includeTestScreens={false}` (AC3, AC5). |
| `apps/api/src/__tests__/routes/carePresenterSessions.routes.test.ts` | **Edit** | Add route test recording `screenKey: 'p01-before-testing', isTestScreen: false, readiness: 'ready'` through `createCdrRouter` plus confirming missing-feature / `canAccessPhi: false` 403 denials reject it (AC3). |
| `tests/integration/carePresenter/carePresenterStore.integration.test.ts` | **Edit** | Assert `store.showScreen` persists and reads back `screenKey: 'p01-before-testing', isTestScreen: false` in MySQL `care_presenter_screen_shown` (AC3). |
| `docs/care-presenter-architecture.md`, `docs/care-presenter-operations.md`, and `apps/api/content/operator-docs/care-presenter-*.md` (via `pnpm updocs`) | **Edit (pending Q3)** | Update the two paragraphs stating there are no real Care screens / production hides Start display; keep links strictly within operator-docs allowlist and sync only via `pnpm updocs`. |

### Explicitly unchanged files (AC1 & invariants)

- `packages/care-presenter/src/contract.ts`
- `packages/care-presenter/src/order.ts`
- `packages/care-presenter/src/wall/ScreenBody.tsx`
- `packages/care-presenter/src/wall/wallStyles.ts`
- `packages/care-presenter/src/wall/WallApp.tsx`
- `packages/care-presenter/src/wall/LiveFrame.tsx`
- `packages/care-presenter/src/index.ts`
- `packages/care-presenter/package.json` (no `@quiver/core-ui`, no new dependencies)
- `apps/care/**` (all files, including `apps/care/src/PresenterWall.tsx`)
- `apps/web/src/features/presenter/*.tsx` and `*.ts` (all production files, including `PresenterView.tsx`, `PresenterScreenList.tsx`, `PresenterStatusPanel.tsx` per Q2 default, `PresenterProvider.tsx`, `applyPresenterEffect.ts`)
- `apps/api/src/**` (zero production API routes, controllers, services, entities, migrations, or audit edits)
- `packages/types/**`, `packages/api-client/**`, `packages/core-ui/**`
- `infra/**`, `.github/**`, Terraform, sanitizer classification maps

---

## Detailed specification of P01

### 1. Contract metadata & view model (`packages/care-presenter/src/careScreens/p01BeforeTesting/index.ts`)

| Field | Value | Rule / rationale |
| --- | --- | --- |
| `key` | `'p01-before-testing'` | Permanent public screen key stored in `care_presenter_screen_shown.screen_key` — never rename once shipped (Hyrum's Law, Bob R1). Matches `carePresenterScreenKeySchema`. |
| `name` | `'Before testing'` | C1: short, unique, patient-friendly name shown in `PresenterScreenList`, `Next`/`Previous`, status indicator, and `SessionSummary`. |
| `description` | `'Explain how hearing will be measured before audiometric testing.'` | C2: one-line provider-facing description in `PresenterScreenList`. |
| `patientSafe` | `true` | C4: Flo's pre-approved `patientSafe` sign-off (`bd081d26`) satisfied by Mark ruling `581a56fc` (option (b)); Q1 confirms non-verbatim strings. |
| `enabled` | `true` | C13: ships live in production per Mark ruling. Setting to `false` withdraws P01 with zero presenter changes. |
| `isTestScreen` | `false` | Production Care screen; passes `isPresentable(screen, { includeTestScreens: false })`. |
| `sortOrder` | `10` | Sorts first across all visit types (tiebreak ahead of `test-a` at `sortOrder: 10` in non-prod). |
| `appliesTo` | `[]` | C10: applies to every visit type (new-patient eval, annual re-tests, etc., per Flo `16f21b04`). |
| `readiness` | `() => 'ready'` | Always `'ready'` for any open presenter session. |
| `buildViewModel` | `(): ScreenViewModel => ({ readiness: 'ready' })` | Exact allowlisted 1-key payload `['readiness']`. Ignores `input.data` and `input.testSessionLabel`. Zero `providerNotes`, zero patient fields, zero invented numeric score, zero target position. |
| `previewViewModel` | `{ readiness: 'ready' }` | Static non-PHI model only (C3, AC4). Renders the full static P01 canvas inside `PresenterScreenList`'s `ScreenPreview`. |
| `providerNotes` | Generic non-PHI string (see Copy table below) | C11: starts with `FLO225-4` referral-hold bullet, followed by `FLO225-5` companion bullet and concise 12-dimension talking points. Never sent over `postMessage`, never rendered on wall; kept strictly generic because the wall bundle imports `SCREEN_REGISTRY` (Blackhat `f0515731` #3). |
| `Render` | `P01BeforeTestingRender` | Patient-wall canvas component. |
| `NotReady` | `P01BeforeTestingNotReady` | C7: plain-wording fallback (`"Before testing"` / `"This screen is not ready yet."`). |
| `dataSource` / `ProviderTools` | Omitted (`undefined`) | Static framing screen; zero Suno/NOAH/sidecar calls and no provider controls. |

### 2. Patient-facing copy & provider-only notes (verbatim lock)

| Surface | Slot | Text | Source / confirmation |
| --- | --- | --- | --- |
| Wall (`Render`) | Heading (`<h1>`) | `Before testing` | Card §1 (`P01 — Before testing`); Q1 asks Flo to confirm (alt: `How we measure your hearing`). |
| Wall (`Render`) | Quiet score ring caption | `Your Speech Access Score: after testing` | Card §1, AC3, `FLO225-2` (verbatim). Ring center has zero digits/scores. |
| Wall (`Render`) | Neutral bullseye SVG | *(illustration only — concentric rings, zero position marker, zero dot, zero target label)* | Card §1, AC3, `FLO225-6`, Mark ruling `581a56fc` option (b). |
| Wall (`Render`) | Promise 1 | `One clear score, explained in plain language` | Card §1, AC3, `FLO225-6`, Flo pre-approved line (`bd081d26`), Mark ruling `581a56fc` (verbatim). |
| Wall (`Render`) | Promise 2 | `Your real-world listening goals` | Card §1 (exact phrase; Q1 confirms with Flo). |
| Wall (`Render`) | Promise 3 | `Tracked over time across 12 dimensions of hearing care` | Card §1 (exact phrase, replaces "8 dimensions"; Q1 confirms with Flo). |
| Wall (`Render`) | Expectation line (`EXPECTATION_COPY`) | `Testing is simple and painless. It takes about 20 to 30 minutes, and we'll go through your results together right after.` | Card §1, §5, `FLO225-1` (verbatim). Single-line constant: dropping the minute estimate if Megan declines is a one-line edit to `"Testing is simple and painless, and we'll go through your results together right after."` (zero dead branches). |
| Wall (`NotReady`) | Fallback body | `Before testing` / `This screen is not ready yet.` | Contract C7 plain-wording fallback (matches `testScreens.tsx:74-78`). |
| Provider panel only (`providerNotes`) | Bullet 1 (must be first) | `Confirm there is no medical-referral hold from the intake review before starting.` | Card §1, `FLO225-4` (verbatim). |
| Provider panel only (`providerNotes`) | Bullet 2 | `If a family member is with the patient, invite them to follow along.` | Card §1, `FLO225-5` (verbatim). |
| Provider panel only (`providerNotes`) | Bullet 3 | `Explain that today's testing gives one clear Speech Access Score tied to their listening goals, and that their Care Report tracks hearing care across 12 dimensions over time — without promising a personal target before fitting.` | Card §1 concise 12-dimension talking points (generic non-PHI only; Q1 confirms with Flo). |

### 3. Visual layout, palette, readability & a11y (`P01BeforeTestingView.tsx`)

- **Palette (dark wall palette only, inline `CSSProperties`, zero Tailwind classes, zero `@quiver/core-ui`):**
  - Canvas background: inherited `#0b2545` (`wallRootStyle.background` / `ScreenPreview`).
  - Surface panels (visual frame & expectation footer): `#061a33` (matching `LiveFrame.tsx:34`) with `2px solid rgba(255, 255, 255, 0.28)` border and `borderRadius: 16`.
  - Primary text: `#ffffff` (15.1:1 contrast on `#0b2545`; 17.6:1 on `#061a33` — WCAG AAA).
  - Caption / secondary text: `#e2ecf7` (12.5:1 on `#0b2545`; 14.7:1 on `#061a33` — WCAG AAA).
  - Step numerals (`1`, `2`, `3`): solid `#ffffff` circle badge with `#0b2545` bold numeral (15.1:1 contrast) so list progression never depends on color alone.
  - Quiet score ring SVG (`160×160`, `viewBox="0 0 160 160"`): single dashed empty circular track (`stroke="rgba(255, 255, 255, 0.45)"`, `strokeWidth={10}`, `strokeDasharray="10 10"`, `fill="none"`) with an empty center (zero numbers, zero arc fill, zero fake score) and `data-testid="p01-score-ring"`.
  - Neutral bullseye SVG (`160×160`, `viewBox="0 0 160 160"`): four neutral concentric `<circle>` rings (`r = 68, 50, 32, 14`, `fill="none"`, `stroke="rgba(255, 255, 255, 0.35)"` outer rings and `rgba(255, 255, 255, 0.55)` inner ring, plus two subtle centered crosshair `<line>` elements). **Strictly zero** position dot, pin, arrow, wedge, shaded target band, or filled marker circle, with `data-testid="p01-neutral-bullseye"`.
- **Typography & viewport budget (`1280×720`, `1920×1080`, and `ScreenPreview` at `0.22` scale):**
  - Every body text element uses `WALL_MIN_BODY_PX` (`24 px`) or `WALL_BODY_PX` (`28 px`): heading `42 px`, promises `26 px` (`>= WALL_MIN_BODY_PX`), score ring caption `24 px` (`WALL_MIN_BODY_PX`), expectation line `24 px` (`WALL_MIN_BODY_PX`).
  - Vertical layout uses `height: '100%'`, `display: 'flex'`, `flexDirection: 'column'`, `justifyContent: 'space-between'`, `gap: 20`, `boxSizing: 'border-box'`:
    - Header (`~49 px`) + two-column middle band (`flex: 1`, left visual panel `flex: '0 0 46%'` holding the two `160×160` SVGs side-by-side with the score ring caption beneath the score ring, right column holding the 3-item `<ol>` of promises, total `~320 px`) + bottom expectation bar (`~102 px`) ≈ **`511 px`** total height, fitting comfortably inside the **`603 px`** usable height at `1280×720` (after `LiveFrame`'s ~53 px label and `wallScreenStyle`'s 64 px vertical padding under `overflow: 'hidden'`) with ~92 px margin, scaling cleanly to `1920×1080` (`963 px` height) and remaining recognizable in `ScreenPreview` (`1280×720` scaled × `0.22`).
- **Accessibility & passive-wall invariants:**
  - Zero interactive elements (`a`, `button`, `input`, `select`, `textarea`, `[role="button"]`) anywhere in `Render` or `NotReady` (AC-10, AC-34).
  - Semantic landmarks/structure (`<h1>`, `<ol>`/`<li>`, `<p>`).
  - Decorative SVGs carry `aria-hidden="true"` and `focusable="false"` (clean under `jsx-a11y`, and ensures assistive tech never announces an invented clinical label such as "target").

---

## Invariants & stop-and-escalate rules

1. **Addition-only inside `packages/care-presenter`:** The only shared-file edit in `packages/care-presenter` is registering P01 in `CARE_SCREENS` (`src/screens.ts`). `contract.ts`, `order.ts`, `ScreenBody.tsx`, `wallStyles.ts`, `WallApp.tsx`, `LiveFrame.tsx`, `index.ts`, `package.json`, and `apps/care/**` stay unchanged.
2. **Styling seam:** Zero `@quiver/core-ui` imports and zero Tailwind classes in `packages/care-presenter`.
3. **Zero new PHI paths:** Zero new API routes, zero new DB tables/migrations, zero Suno/NOAH/sidecar calls, zero patient fields in `buildViewModel()` or `previewViewModel`.
4. **Wall payload hygiene:** `buildViewModel()` returns exact allowlisted keys `['readiness']`; `providerNotes` stays generic non-PHI text and never leaves the provider window or enters the wall DOM.
5. **No invented score or pre-fitting target:** Score ring shows zero numeric scores; neutral bullseye has zero marked position or target band; promise 1 uses Flo's pre-approved option (b) copy verbatim.
6. **Permanent key:** `'p01-before-testing'` is never renamed once shipped.
7. **Stop-and-escalate:** If building P01 unexpectedly requires editing `contract.ts`, `order.ts`, `ScreenBody.tsx`, `apps/care`, `apps/api` production code, or adding any dependency to `packages/care-presenter`, stop and flag it under Questions for LeBron rather than editing silently.

---

## Deploy safety & halfway-failure analysis

- **Migrations & API:** Zero database migrations, zero DDL/DML, zero backfills, zero new API routes, zero new environment variables, and zero Terraform/IAM changes. `care_presenter_screen_shown.screen_key` (`varchar(64)`) and `carePresenterScreenKeySchema` already accept `'p01-before-testing'`.
- **Deploy order (verified against `.github/workflows/deploy-test.yml` & `.github/workflows/release-prod.yml`):**
  1. CI gates & builds (`pnpm lint`, `pnpm typecheck`, `pnpm build`, unit + integration tests).
  2. Sync `apps/web/dist/` to S3 + CloudFront invalidation (`deploy-test.yml:240`, `release-prod.yml:346`).
  3. Migrations task (no-op for this card) and `terraform apply` / ECS API deploy (`deploy-test.yml:255,271`, `release-prod.yml:373,413`).
  4. Sync `apps/care/dist/` (and Apex) to S3 + CloudFront invalidation (`deploy-test.yml:280`, `release-prod.yml:435`).
  5. ECS stability check and `pnpm test:smoke` (`deploy-test.yml:285-294`, `release-prod.yml:441-451`).
- **What happens if the deploy stops halfway:**
  - **Halts before Step 2 (`apps/web` not synced):** Neither `apps/web` nor `apps/care` has P01; production remains unchanged.
  - **Halts after Step 2, before Step 4 (`apps/web` synced, old `apps/care` still served):** New `apps/web` exposes **Start display** in production with P01 in `CARE_SCREENS`, while the old `apps/care` wall bundle does not yet know `'p01-before-testing'`. When the provider clicks Show on P01, `WallApp.tsx:76-82` sees `findPresentable(registry, 'p01-before-testing', options) == null` and **fails safely to the neutral welcome screen**, reporting `{ kind: 'neutral' }` back to the provider (no crash, no broken DOM, no PHI leak). Finishing Step 4 (`deploy-guest-bundles.sh`) resolves it immediately once the Care window reloads.
  - **Rollback lever (C13):** Flipping `enabled: false` on `p01BeforeTestingScreen` withdraws P01 from production in a single one-line edit with zero presenter or DB changes.

---

## Acceptance criteria → Test matrix (`QVR-225-AC1`..`QVR-225-AC5`)

All assertions use literal expected strings/booleans from the spec (never imported policy constants). Coverage target: **≥ 90% lines and branches** on every new file (`p01BeforeTesting/index.ts`, `P01BeforeTestingView.tsx`) and changed lines (R9.3, R10.3). Every AC includes a real entry point, negative/denial checks (R10.5), and the exact change that turns it red (R10.1).

| ID | Acceptance criterion | Test file (new / extended) | Real entry point | Key assertions (spec literals & negative/denial checks) | Exact change that turns this test red |
| --- | --- | --- | --- | --- | --- |
| `QVR-225-AC1` | **AC1 — Addition-only plug-in & `wallStyles.ts` styling seam** | `packages/care-presenter/src/__tests__/p01BeforeTesting.test.tsx` (**new**) + build/diff verification | `CARE_SCREENS`, `SCREEN_REGISTRY`, `listPresentable`, `suggestedOrder`, and rendered `<WallApp registry={SCREEN_REGISTRY} includeTestScreens={false} ... />` | `CARE_SCREENS` registers `'p01-before-testing'` (`name: 'Before testing'`, `patientSafe: true`, `enabled: true`, `isTestScreen: false`, `sortOrder: 10`, `appliesTo: []`, `dataSource: undefined`). Sorts ahead of `'test-a'` when test screens are on and applies to `'new_patient_eval'`, `'annual_retest'`, and `null` via `suggestedOrder`. Every element inside P01's rendered wall DOM has zero `class` attributes (no Tailwind classes), zero interactive controls (`a, button, input, select, textarea, [role="button"]`), and every visible `<p>`/`<li>` has inline `fontSize >= 24`. Build check verifies both `apps/web` and `apps/care` compile cleanly without touching `contract.ts`, `order.ts`, `ScreenBody.tsx`, `wallStyles.ts`, `package.json`, or `apps/care/**`. | Remove P01 from `CARE_SCREENS`, change `key`/`sortOrder`/`appliesTo`, add any Tailwind `className` or interactive control inside P01, or drop a wall body text element below `24px`. |
| `QVR-225-AC2` | **AC2 — Production registry check & preserved `isTestScreen` invariant (Blackhat #1)** | `packages/care-presenter/src/__tests__/contract.test.ts` (update `:40`) + `p01BeforeTesting.test.tsx` | `isPresentable(screen, { includeTestScreens: false })`, `listPresentable(SCREEN_REGISTRY, { includeTestScreens: false })`, `findPresentable(...)` | `listPresentable(SCREEN_REGISTRY, { includeTestScreens: false })` contains `'p01-before-testing'` AND `.filter((s) => s.isTestScreen)` equals `[]` (preserving the AC-74 invariant). `findPresentable(SCREEN_REGISTRY, 'p01-before-testing', { includeTestScreens: false })` returns the screen and passes `isPresentable(..., { includeTestScreens: false }) === true`. **Negative / denial cases:** copies of P01 with `patientSafe: false`, `enabled: false`, or `isTestScreen: true` each fail `isPresentable(..., { includeTestScreens: false })`, and `findPresentable(SCREEN_REGISTRY, 'test-a', { includeTestScreens: false })` returns `null`. | Set `enabled: false`, `patientSafe: false`, or `isTestScreen: true` on P01, remove P01 from `CARE_SCREENS`, or allow any `isTestScreen: true` screen when `includeTestScreens: false`. |
| `QVR-225-AC3` | **AC3 — End-to-end presenter behavior (PresenterView → WallApp/PresenterWall + `care_presenter_screen_shown` recording + End clears to neutral)** | (a) `apps/web/src/features/presenter/__tests__/p01BeforeTesting.presenter.test.tsx` (**new**)<br>(b) `apps/api/src/__tests__/routes/carePresenterSessions.routes.test.ts` (extended)<br>(c) `tests/integration/carePresenter/carePresenterStore.integration.test.ts` (extended) | (a) Real `<PresenterProvider registry={SCREEN_REGISTRY} includeTestScreens={false}>` + `<PresenterView>` bridged via `postMessage` to real `<WallApp registry={SCREEN_REGISTRY} includeTestScreens={false}>`<br>(b) Real Express `createCdrRouter` `POST /api/cdr/presenter-sessions/:slug/screens`<br>(c) Real MySQL `createTypeormCarePresenterStore.showScreen` / `listScreens` | (a) Selecting `screen-p01-before-testing` in `PresenterView` (clicking **Show on display**) renders on `WallApp`: `[data-testid="p01-score-ring"]` with zero numeric digits and literal caption `"Your Speech Access Score: after testing"`; `[data-testid="p01-neutral-bullseye"]` with concentric `<circle>` rings and zero dot/marker/target-band elements or `"personal target"` text; all 3 promises (`"One clear score, explained in plain language"`, `"Your real-world listening goals"`, `"Tracked over time across 12 dimensions of hearing care"`) with zero `"8 dimensions"` text; literal expectation copy (`"Testing is simple and painless. It takes about 20 to 30 minutes, and we'll go through your results together right after."`); patient label outside `wall-screen`; calls `carePresenter.recordScreen(slug, { kind: 'shown', screenKey: 'p01-before-testing', readiness: 'ready', isTestScreen: false }, xOrgContext)`. Clicking **End session** clears `WallApp` to `[data-testid="wall-neutral"]` and removes all P01 content and `wall-patient-label`. Also exercises `NotReady` via `{ readiness: 'not_ready' }` / `{ readiness: 'not_applicable' }` through `WallApp`.<br>(b) `POST /api/cdr/presenter-sessions/:slug/screens` with `{ kind: 'shown', screenKey: 'p01-before-testing', readiness: 'ready', isTestScreen: false }` returns `200` and records the row; **denial cases:** missing clinical-review/Bullseye feature returns `403`, and `canAccessPhi: false` returns `403` with zero rows written.<br>(c) MySQL store persists `screenKey: 'p01-before-testing', isTestScreen: false, readiness: 'ready'` in `care_presenter_screen_shown` and reads it back. | Omit/alter any required wall copy string, render a numeric score in the ring, add a marked position/target to the bullseye, pass the wrong `screenKey` or `isTestScreen: true` to `recordScreen`, fail to clear to neutral on End, or weaken the CDR route feature/PHI guard. |
| `QVR-225-AC4` | **AC4 — Wall payload hygiene (exact allowlist, zero `providerNotes`, zero patient fields, zero invented score/target, static `previewViewModel`)** | `packages/care-presenter/src/__tests__/p01BeforeTesting.test.tsx` (**new**) | `p01.readiness(poisonedInput)`, `p01.buildViewModel(poisonedInput)`, `p01.previewViewModel`, and `providerToWallMessageSchema.safeParse(...)` | Pass a poisoned `ScreenInput` containing `{ data: { givenName: 'Alice', familyName: 'Example', dateOfBirth: '1950-01-02', patientSlug: 'a'.repeat(24), score: 87, target: 65, providerNotes: 'leaked' }, testSessionLabel: 'Test Session K7M2' }`. Assert `readiness` returns `'ready'`, `Object.keys(vm).sort()` equals exact allowlist `['readiness']`, `vm` deeply equals `{ readiness: 'ready' }`, and `JSON.stringify(vm)` contains zero `providerNotes` text, zero patient/session fields, and zero digits/scores/target positions. Assert `p01.previewViewModel` deeply equals `{ readiness: 'ready' }` with exact keys `['readiness']` and is not mutated across `buildViewModel` calls. Assert rendered wall DOM has zero invented scores (no digits inside `p01-score-ring`) and zero target positions (no marker/dot/filled circle inside `p01-neutral-bullseye`, no `"personal target"` string). | Copy `input.data`, `testSessionLabel`, `providerNotes`, any patient field, any numeric score, or any target position into `buildViewModel()` or `previewViewModel`, or add any unallowlisted key to `buildViewModel()`. |
| `QVR-225-AC5` | **AC5 — Provider notes placement (provider panel ONLY, never on wall wire or wall DOM)** | `apps/web/src/features/presenter/__tests__/p01BeforeTesting.presenter.test.tsx` (**new**) + `packages/care-presenter/src/__tests__/p01BeforeTesting.test.tsx` (**new**) | Real `<PresenterProvider>` + `<PresenterView>` (`<PresenterStatusPanel>`) bridged to real `<WallApp>` | When P01 is live in `PresenterView`, `[data-testid="provider-notes"]` displays the referral-hold check (`"Confirm there is no medical-referral hold from the intake review before starting."`) as the first bullet, the companion prompt (`"If a family member is with the patient, invite them to follow along."`), and the concise 12-dimension talking points. **Negative assertions:** inspect every `postMessage` payload sent to the wall AND the entire `WallApp` DOM (`wall-root`) — none of `"medical-referral hold"`, `"family member"`, `"invite them to follow along"`, or `"providerNotes"` appears anywhere in any wall message or wall DOM text. Assert `p01.providerNotes` contains generic wording only (no patient placeholders/PHI). | Render `providerNotes` in `P01BeforeTestingRender`, copy `providerNotes` into `buildViewModel()`, omit or reorder the referral-hold bullet, omit the companion bullet, or drop `providerNotes` from `PresenterStatusPanel`. |

### Build verification commands (for the upcoming implementation run)

1. Package tests, coverage, lint, and typecheck:
   - `pnpm --filter @quiver/care-presenter test`
   - `pnpm --filter @quiver/care-presenter exec vitest run --coverage` (verify ≥ 90% lines & branches on new files)
   - `pnpm --filter @quiver/care-presenter lint` (expect 0 errors, 0 warnings on new/edited files)
   - `pnpm --filter @quiver/care-presenter typecheck`
2. Host app tests & production builds (proving `wallStyles.ts` seam builds cleanly in both `apps/web` and `apps/care` without Tailwind scanning `packages/care-presenter`):
   - `pnpm --filter @quiver/web test -- src/features/presenter/__tests__/`
   - `pnpm --filter @quiver/web typecheck && pnpm --filter @quiver/web lint && pnpm --filter @quiver/web build`
   - `pnpm --filter @quiver/care typecheck && pnpm --filter @quiver/care lint && pnpm --filter @quiver/care build`
3. API route test (and MySQL integration test where DB is available):
   - `pnpm --filter @quiver/api test -- src/__tests__/routes/carePresenterSessions.routes.test.ts`
4. Docs & formatting (if Q3 confirmed):
   - `pnpm updocs`
   - `pnpm format:check`
5. Addition-only diff check:
   - `git diff --name-only master...HEAD` — confirm `contract.ts`, `order.ts`, `ScreenBody.tsx`, `wallStyles.ts`, `index.ts`, `package.json`, and `apps/care/**` are untouched.
   - Note: if the Archimedes calculator smoke test flakes in CI, it is tracked as **QVR-99** — never edit it; re-run and point to QVR-99.

---

## Left to a human

- **Megan (pre-merge clinical copy confirmation, Card §5 / `FLO225-1`):** Confirm the `"20 to 30 minutes"` testing-time phrasing in `EXPECTATION_COPY` before PR merge, or instruct dropping the minute estimate (handled by a one-line edit to `EXPECTATION_COPY` and its test literal).
- **Flo (plan review & `patientSafe` confirmation on Q1):** Review this plan on the draft PR and confirm the non-verbatim framing strings in Q1 preserve her pre-approved `patientSafe` sign-off (`bd081d26`).
- **Crazy Uncle Bob & Blackhat (plan review):** Clear this plan (and Q2/Q3) on the draft PR before Ford triggers the build run.
- **Mark (merge & release gate):** Review and merge to `master`, and create the `v*` production release tag. Bots and agents never merge to `master` or create tags.
- **SME / manual two-window display check (`docs/care-presenter-operations.md`):** Visually verify P01 readability, contrast, and layout fit on real monitors at `1280×720` and `1920×1080` (plus the provider preview) during SME Validation in the test environment.

---

## Implementation done bar (`AGENTS.md`, verified before build completion)

1. **`@quiver/types`:** Unchanged; existing `carePresenterScreenKeySchema` and opaque session/patient/visit slugs remain the public handles.
2. **API routes & guards:** Zero new routes; existing `/api/cdr/presenter-sessions*` routes keep `requireAnyFeature(['cdr.clinical-review.read', 'bullseye.viewer'])` + `requirePhiAccess()` (verified with `p01-before-testing` + denial tests).
3. **`packages/api-client`:** Unchanged; existing `carePresenter.recordScreen` / `start` / `end` methods remain wired through `PresenterProvider`.
4. **UI wired:** P01 registered in `CARE_SCREENS` renders in `PresenterView` / `PresenterScreenList` preview, `PresenterStatusPanel` (`providerNotes`), and `PresenterWall` (`WallApp`), with `NotReady` fallback and existing presenter loading/empty/error states intact.
5. **Operator docs / `pnpm updocs`:** Pending Q3 confirmation, update `docs/care-presenter-architecture.md` and `docs/care-presenter-operations.md` and run `pnpm updocs` in the implementation PR.
6. **PHI audit:** Zero new PHI reads/writes or payload fields; existing session start/resume/end/list audit rows (`req.audit.log`) remain unchanged and carry numeric IDs only.
7. **Tests (`QVR-225-AC1`..`AC5`):** Every AC has a failing-before-change test through the real entry point with spec literals, negative/denial cases (missing feature, `canAccessPhi: false`, `isTestScreen` filtered when `includeTestScreens: false`, wall-payload allowlist, zero `providerNotes` on wall), and ≥ 90% coverage on new/changed files.
