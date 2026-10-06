---
name: FEAT-24 Increment-002 Bullseye default chart
overview: Plan only. One platform-wide Bullseye default chart in platform_setting, edited by platform operators, with the API as the only source of rings and dB breakpoints. No application code in this pull request.
todos:
  - id: types-json-kind
    content: Widen the platform-setting catalog with one validated json key bullseye.defaultChart and a shared Zod schema plus pad helper in @quiver/types.
    status: pending
  - id: settings-read-write
    content: Resolve env > valid DB > catalog fallback in PlatformSettingsService, reject invalid saves, and audit through platform_setting.updated and platform_setting.cleared.
    status: pending
  - id: settings-page
    content: Add the Bullseye group to the existing Platform settings page and keep replace-all from dropping other keys.
    status: pending
  - id: bullseye-api
    content: Thread the resolved default through resolveBullseyeConfig, preview.chart, and GET /api/bullseye/defaults.
    status: pending
  - id: web-single-source
    content: Remove web ring and breakpoint hardcodes; initialize the operator panel and Simulator from the API and pad by the last gap.
    status: pending
  - id: docs-tests
    content: Update bullseye clinical, engineering, and identity §10.5, run pnpm updocs, and add the tests listed in this plan.
    status: pending
isProject: false
---

# FEAT-24 Increment-002 — Bullseye configurable default chart (implementation plan)

**Status:** Plan only. Bob (engineering) and Blackhat (security) clear this document before any application code, migration, test, or doc edit. Mark Gidman merges. This pull request stays draft.

**Baseline:** `master` @ `09239db1` (2026-10-05, `Merge branch 'feature/feat-50-noah-es-inc-001'`). The spec was written against `f92fd76` (2026-09-23). Line numbers below are from `09239db1`. NOAH ES has since added scalar `noahEs.*` keys to the platform-setting catalog (`packages/types/src/platformSettingsCatalog.ts` lines 140–223).

**Marks locks (these win wherever they differ from the spec):**

1. One platform-wide default in `platform_setting`. Platform operators edit it on the existing Platform settings page. No org, practice, or user overrides.
2. "Spacing" means the dB breakpoints. Chart geometry stays as it is.
3. One typed JSON key `bullseye.defaultChart = { rings, breakpoints }` with Zod validation. Two keys are acceptable only if a PR says why. This plan uses one key.
4. Fallback is 3 rings at 5 / 10 / 15. Env override follows the existing convention. Audit goes through the existing `platform_setting.updated` and `platform_setting.cleared` events.
5. The API is the only source of the default. Remove the web hardcodes.
6. When a user adds a ring, pad by the last gap between breakpoints, not +5.
7. The Care Report (FEAT-28) handoff is a note only. Do not build it here.

Spec Open/Confirm rows 3–8 are closed by those locks. Row 9 (clinical sign-off) stays open. See [Open questions](#13-open-questions).

## Rules this implementation exercises

Cite these in the implementation PR (**R9.11**).

- **R3.1, R3.2, R3.4.** The new defaults handler parses nothing from the client, calls `PlatformSettingsService`, and returns JSON. It does not touch TypeORM. `resolveBullseyeConfig` stays a pure function the engine can call without HTTP.
- **R3.6.** The new catalog key gets a `case` in `readEnvOverride`. The `never` default stays.
- **R4.1, R4.5, R4.6, R4.8, R4.10.** Save rejection is `sendProblem` 400. One Zod schema in `packages/types` is composed into the platform-settings write schema. No second validator. Rebuild `@quiver/types` before API tests.
- **R4.9.** The new api-client method runs `parseWithSchema`, matching `packages/api-client/src/internalPlatformSettings.ts` lines 19–21.
- **R5.4, R5.5.** The chart type, schema, fallback constant, and pad helper live in `@quiver/types`. Resolution stays on `PlatformSettingsService`. No second settings loader.
- **R6.1.** `BULLSEYE_DEFAULT_CHART` is read only in `apps/api/src/config/env.ts`. Do not copy the `process.env` read at `PlatformSettingsService.ts` lines 302–307 (`readBoundedIntEnv` for `noahEs.*`). That read already drifts from identity §10.5 ("the service does not read `process.env` directly"). This increment does not move the NOAH readers.
- **R6.5.** Add a commented `BULLSEYE_DEFAULT_CHART` placeholder to `apps/api/.env.example`. Leave the missing `NOAH_ES_*` lines as pre-existing debt.
- **R7.1, R7.2.** There is no structured logger in `apps/api/src`. Log the invalid-value warning with `console.warn`, once per process per failure reason, with the setting key and a reason code. Do not log the raw env string, a patient, or a measure. Breakpoints are not PHI. The warning still stays free of clinical payloads.
- **R9.10.** No migration. `value_json` is already a MySQL `json` column (`apps/api/src/migrations/1745645100075-PlatformSetting.ts` lines 8–14). `setting_key` is `varchar(64)`; `bullseye.defaultChart` is 22 characters.
- **R10.1, R10.2.** Tests assert the acceptance outcomes (fallback chart, rejected save, last-gap pad, guard denial), not call counts.

No new ADR. The 60-second settings cache is already the accepted tradeoff in identity §10.5 (lines 937–939). Bullseye reads go through that same cache.

## 1. Survey (master `09239db1`)

### 1.1 `platform_setting`

| Piece | Where | What is true today |
| --- | --- | --- |
| Entity | `apps/api/src/entities/PlatformSetting.ts` lines 3–16 | PK `setting_key`. `value_json` is JSON, typed in TypeORM as `string \| number \| boolean` (lines 8–10). |
| Catalog | `packages/types/src/platformSettingsCatalog.ts` | Header lines 1–8: non-secret scalars only (`string \| number \| boolean`). `PlatformSettingValueKind` line 11 is `'string' \| 'number' \| 'boolean'`. `defaultValue` line 23 is `string \| number \| boolean`. `envVar` line 25 wins over the DB when set. Comment line 22: catalog default must match the `env.ts` fallback. Keys are Suno, `workQueue.maxConcurrentHeavy`, and eight `noahEs.*` scalars (lines 33–224, key list 226–245). No JSON kind. No Bullseye key. |
| Zod | `packages/types/src/schemas/platformSettings.ts` | `putPlatformSettingsRequestSchema` lines 70–77 is a strict object of `suno`, `workQueue`, and `noahEs`. GET meta schema lines 84–91 adds `sources`. There is no chart schema. |
| Payload types | `packages/types/src/api/platformSettings.ts` lines 4–39 | Same three groups. `PlatformSettingSource` is `'env' \| 'database' \| 'default'`. |
| Service | `apps/api/src/services/platformSettings/PlatformSettingsService.ts` | Precedence in `getEffective` lines 173–194: env override, else DB row, else `platformSettingCatalogDefault`. In-process TTL 60s (line 51), busted on write (`clearCache` lines 169–171, 270). `replaceAll` lines 252–272 deletes every row, then inserts one row per catalog definition. `clearAll` lines 274–283 deletes every row. `diffStored` lines 323–333 uses `!==`, which is correct for scalars and wrong for objects. `readEnvOverride` lines 53–96 is an exhaustive switch. Suno and work-queue cases call `env.ts`. `noahEs.*` cases call local `readBoundedIntEnv` (lines 302–307), which reads `process.env` and returns `undefined` when the value is empty or out of range. |
| HTTP + audit | `apps/api/src/controllers/platformSettingsInternalController.ts` | `put` lines 25–49 validates with `putPlatformSettingsRequestSchema`, calls `replaceAll`, logs `platform_setting.updated` with `details: { mode: 'replace', changes, envOverriddenKeys }`. `clear` lines 52–71 logs `platform_setting.cleared` with `mode: 'clear'`. Both use `req.audit.log`. Actions: `apps/api/src/audit/platformSettingsAuditActions.ts` lines 6–8. |
| Routes | `apps/api/src/routes/authDomains.ts` lines 77–91 | `GET`, `PUT`, and `DELETE` `/api/internal/platform-settings` each use `requireOperator()`. Mounted at `/api/internal` from `apps/api/src/app.ts` line 328. `PlatformSettingsService` is constructed once at `app.ts` line 260. |
| Audit contract | `docs/identity-and-auth-architecture.md` §10.5 lines 925–943 | Stored before/after (not the env-shadowed effective value). `envOverriddenKeys` lists keys still sourced from env after the write. Redaction (`apps/api/src/services/audit/AuditLogWriter.ts` lines 45–64) walks plain objects and leaves arrays intact. Keys `rings` and `breakpoints` do not match the secret redaction list (lines 30–42). |
| Env convention | `apps/api/src/config/env.ts` | Example pair: `getSunoApiPageDelayMs` lines 173–177 embeds the catalog fallback (`1000`). `readSunoApiPageDelayMsOverride` lines 179–187 returns `undefined` when unset, empty, or not a valid in-range number, so an invalid env var is not an override. The same shape is used for the other numeric readers (lines 195–283). A set, valid value is an override even when it equals the catalog default (`readSunoApiBaseUrlOverride` lines 140–151). |

### 1.2 Platform settings page

- Route: `apps/web/src/App.tsx` line 345 wraps `/admin` in `AdminGate`. Line 448 renders `AdminPlatformSettingsRoute` at `platform-settings`.
- `AdminGate` (`apps/web/src/routes/admin/AdminGate.tsx` lines 16–24) requires `isOperatorSession` and refuses an impersonating session. The API gate remains `requireOperator()`.
- Page: `apps/web/src/routes/admin/platform-settings/index.tsx`.
  - Group cards lines 50–66 (`suno`, `workQueue`, `noahEs`). The page walks `PLATFORM_SETTING_DEFINITIONS` (lines 68–87, 240–318).
  - One form, one Save. `saveMutation` lines 186–195 sends the whole `PlatformSettingsPayload` to `client.internalPlatformSettings.put`.
  - Zod resolver is `putPlatformSettingsRequestSchema` (lines 126–130). A body missing a group fails client-side and, if it reached the API, fails the strict schema.
  - Source badge lines 254–288: `env` → "Overridden by environment" plus the amber "`{envVar}` is set on this API task…" note. `database` and `default` get outline badges. Env-overridden inputs stay editable. The saved row is still written and stays shadowed until the env var is cleared (identity §10.5 lines 935–936).
  - The generic input (lines 289–305) treats `valueKind === 'number'` as a number and everything else as text. A JSON object would render as `"[object Object]"`. The Bullseye group needs its own inputs inside this same form.
  - Reset (lines 197–207, 336–357) calls `DELETE` and clears every catalog row.

### 1.3 Every current ring / breakpoint hardcode and +5 pad

Product literals and pads (change these):

| File | Lines | What |
| --- | --- | --- |
| `apps/api/src/services/bullseye/bullseyeConfig.ts` | 30–31 | `BULLSEYE_DEFAULT_RINGS = 3`, `BULLSEYE_DEFAULT_BREAKPOINTS = [5, 10, 15]`. These stay as the fallback constants. |
| same | 45–52 | `resolveBullseyeConfig` seeds from those constants, trims with `slice`, and pads with `(breakpoints.length + 1) * 5`. |
| `apps/web/src/components/bullseye/BullseyeConfigControls.tsx` | 93–97 | `DEFAULT_BULLSEYE_CONFIG = { rings: 3, breakpoints: [5, 10, 15], weights }`. |
| same | 55 | Rings input empty/NaN falls back with `parseInt(...) \|\| 3`. |
| same | 99–106 | Deprecated aliases `BullseyeOperatorConfig`, `DEFAULT_OPERATOR_CONFIG`, `BullseyeOperatorControls`. Nothing outside this file imports them. |
| `apps/web/src/components/bullseye/bullseyeDisplayUtils.ts` | 39–42 | `previewToDisplayResult` hardcodes `chart: { rings: 3, breakpoints: [5, 10, 15] }`. |
| `apps/web/src/components/bullseye/BullseyeView.tsx` | 41 | Operator panel state starts at `DEFAULT_BULLSEYE_CONFIG`. |
| same | 96–107 | Pad `(breakpoints.length + 1) * 5` when `rings !== breakpoints.length`. |
| `apps/web/src/components/bullseye/simulator/BullseyeSimulatorView.tsx` | 34 | Session config starts at `DEFAULT_BULLSEYE_CONFIG`. |
| same | 40–48 | Same +5 pad. |
| `apps/web/src/components/bullseye/simulator/BullseyeSimulatorConfigDialog.tsx` | 40–46 | Same +5 pad on the draft. |
| same | 78 | Rings input uses `parseInt(...) \|\| 3`. |

Searched with `rg` across `apps/api`, `apps/web`, and `packages` for `BULLSEYE_DEFAULT_RINGS`, `DEFAULT_BULLSEYE_CONFIG`, `[5, 10, 15]`, and `(breakpoints.length + 1) * 5`. No other product pad or ring/breakpoint default literal. Weights stay hardcoded (`bullseyeConfig.ts` lines 7–17, `apps/web/src/components/bullseye/bullseyeWeightUtils.ts`). Chart geometry stays in `packages/core-ui/src/components/bullseye/bullseye-chart.tsx` lines 93–96 (`radiusStep = maxR / (rings + 1)`, wedge highlight only when `ring > 0`).

Assertion sites that mention 5 / 10 / 15 and must keep asserting the fallback outcome, fed by the API or the fallback constant, not by a component literal:

- `apps/api/src/services/bullseye/__tests__/bullseyeEngine.test.ts` line 28.
- `apps/web/src/__tests__/bullseye/simulator.routes.smoke.test.tsx` line 92 (expects the summary text `3 rings · breakpoints 5, 10, 15 dB` on first paint).

### 1.4 Bullseye API and UI today

- Routes: `apps/api/src/routes/bullseye.ts` lines 7–17. `POST /compute` and `POST /preview` are `requireFeature(..., 'bullseye.viewer')` plus `requirePhiAccess()`. `POST /simulate` is `requireFeature(..., 'bullseye.simulator')` and does not require PHI. Mounted at `app.ts` line 350 as `createBullseyeRouter(dataSource)` with no settings service.
- Preview response has no `chart`. `BullseyePreviewResponse` is `packages/types/src/api/bullseye.ts` lines 64–72. `toPreviewResponse` is `apps/api/src/services/bullseye/bullseyeComputeLoad.ts` lines 54–79.
- Compute applies `config` only for operators. Non-operators get 403 (`bullseyeController.ts` lines 182–190). Schema lines 16–22. Denial test: `apps/api/src/__tests__/controllers/bullseyeController.test.ts` lines 67–81.
- `computeBullseye` (`bullseyeEngine.ts` line 60) calls sync `resolveBullseyeConfig`. `ringForError` is lines 51–57. Chart on the compute response is lines 159–162.
- Client: `packages/api-client/src/bullseye.ts` lines 14–39 exposes `compute`, `preview`, `simulate`. No defaults method.
- Web hooks: `apps/web/src/hooks/useBullseyeCompute.ts`. Preview is PHI-gated in the hook (lines 14–24) and the viewer/simulator pages sit inside `RequirePhiAccess` (`App.tsx` lines 187–194). That web layout gate stays.
- Feature keys already exist: `packages/types/src/featureCatalog.ts` lines 13–14 (`bullseye.viewer`, `bullseye.simulator`). No new key.
- `requireAnyFeature` is the existing OR guard (`apps/api/src/services/authz/featureGuards.ts`, used for example by `apps/api/src/routes/archimedes.ts` lines 10–11).

### 1.5 What is stored with a score

Nothing. There is no Bullseye score entity under `apps/api/src`. Compute and simulate return JSON for the request. Operator and Simulator edits live in React state (`BullseyeView.tsx` line 41, `BullseyeSimulatorView.tsx` line 34) and are sent on the next compute or simulate. They are not written to a table.

## 2. Design decision — one JSON key

**Decision:** one catalog key `bullseye.defaultChart`.

```ts
{ rings: number, breakpoints: number[] }
```

Group `bullseye`, field `defaultChart`, `valueKind: 'json'`, `envVar: 'BULLSEYE_DEFAULT_CHART'`.

Two keys (`bullseye.default_rings` plus a JSON array) are not used. One object keeps the length invariant inside a single Zod schema and a single audit before/after. Mark's lock prefers one key.

### Widening `PlatformSettingValueKind`

Add `'json'` to the kind union. The catalog header (lines 1–8) stays a non-secret boundary and gains one sentence: a `json` value is a validated non-secret object, and a secret is still not expressible here (no ciphertext, no plaintext secret). Identity §10.5 lines 941–942 already say `value_json` is plaintext and operator-visible and that secrets stay in Secrets Manager or KMS columns. The implementation adds a sentence there naming `bullseye.defaultChart` as that validated object, and corrects the stale "four Suno keys" sentence (line 943) so the catalog list is the source of keys. Both pages are on the operator-docs manifest (`apps/api/src/operatorDocs/manifest.ts`).

`defaultValue` and the entity `valueJson` / service maps widen from `string | number | boolean` to that union plus the chart object type exported from `@quiver/types`. Do not type the column as `unknown`.

`platformSettingCatalogDefault`, `payloadToFlat`, `flatToPayload`, `storedValues`, `PlatformSettingChange`, and `diffStored` all learn the wider value. `diffStored` compares JSON keys by `rings` and breakpoint list equality so a no-op save does not emit a false change. Scalar keys keep `!==`.

The generic settings input does not grow a JSON textarea. `valueKind === 'json'` for this key renders ring count plus one breakpoint input per ring, with the source badge on the one key `bullseye.defaultChart`.

Files that change together: catalog, `packages/types/src/api/platformSettings.ts`, `packages/types/src/schemas/platformSettings.ts`, the new chart schema module, `PlatformSetting.ts`, `PlatformSettingsService.ts`, `env.ts`, the settings page, and the fixtures that embed a full settings body (section 11).

### Canonical fallback constant

Put `BULLSEYE_FALLBACK_CHART = { rings: 3, breakpoints: [5, 10, 15] }` in `@quiver/types` next to the schema. `bullseyeConfig.ts` keeps `BULLSEYE_DEFAULT_RINGS` and `BULLSEYE_DEFAULT_BREAKPOINTS` and defines them from that constant, so the names the engine already uses remain the documented fallback. The catalog `defaultValue` is the same constant. A test asserts catalog default, `BULLSEYE_DEFAULT_RINGS` / `BULLSEYE_DEFAULT_BREAKPOINTS`, and `BULLSEYE_FALLBACK_CHART` are the same chart. `env.ts` does not embed a second numeric fallback: an unset or invalid env var returns `undefined`, and the service then uses the DB row or the catalog default.

## 3. Validation

One schema, `bullseyeDefaultChartSchema`, in `packages/types` (new module under `packages/types/src/bullseye/`, exported from `packages/types/src/index.ts`). The platform-settings write schema composes it at `bullseye.defaultChart`. The settings form uses that same request schema via the existing resolver. The API save path uses `parseBody` as it does today.

Rules:

- `rings`: integer, minimum 1, maximum 10.
- `breakpoints`: array of finite numbers, length === `rings`, every value > 0, strictly increasing (`>`). Integers are not required; `7.5` is a legal breakpoint. `5, 10, 10` is not.

Save rejection (HTTP 400 problem document, no row write) for:

- rings `0` or `11` (and any non-integer)
- `breakpoints.length !== rings`
- a non-increasing list, including equals
- any value `<= 0`
- a non-numeric or non-finite entry (`NaN`, `Infinity`, a string)

Read path, used by Viewer, Simulator, preview, compute, and the defaults endpoint: an unset key, a DB value that fails the schema, or an unparsable env value resolves to `BULLSEYE_FALLBACK_CHART`. The handler returns 200 with that chart. It does not 500. The warning is the deduped `console.warn` from section R7 above.

`GET /api/internal/platform-settings` continues to return a payload that satisfies `platformSettingsMetaPayloadSchema`. An invalid stored chart is not placed in `values`. See open question 3 for how the page labels that case.

Compute/simulate `config` overrides keep today's schema (`bullseyeController.ts` lines 16–22). This increment does not add the settings rules to per-request overrides. Non-operator `config` stays 403.

## 4. Env override

Name: `BULLSEYE_DEFAULT_CHART`.

Shape: a JSON object, `{"rings":4,"breakpoints":[3,6,10,15]}`. Not wrapped in another key.

`readBullseyeDefaultChartOverride()` in `apps/api/src/config/env.ts`:

- Unset or empty → `undefined` (not an override).
- `JSON.parse` failure, or `bullseyeDefaultChartSchema` failure → `undefined`, plus the deduped warning. A valid DB row still applies. This is the existing numeric-reader convention (invalid env is not an override) and it is what Mark's lock requires. Spec text that can be read as "invalid env forces the fallback even when the DB value is valid" is open question 2.
- Valid object → that object. Source is `env` even when the object equals the catalog default.

Precedence stays env (valid) > DB (valid) > catalog default `3 / [5, 10, 15]`.

The settings page shows the existing "Overridden by environment" badge and the amber `{envVar}` note on the Bullseye chart key when `sources['bullseye.defaultChart'] === 'env'`. Inputs stay editable. A save still writes the row and the env var keeps shadowing it until the var is cleared.

Document the variable as a comment in `apps/api/.env.example` with the fallback JSON as the example. It is not a secret (**R6.7**).

## 5. API as the only source

`PlatformSettingsService` gains `getBullseyeDefaultChart(): Promise<BullseyeDefaultChart>`. It uses `getEffective()` (so it shares the 60s cache and the write bust) and returns the validated chart, or the fallback after a failed read. Callers do not read the table themselves.

`resolveBullseyeConfig` stays synchronous (**R3.4**). Signature gains an optional base chart:

- No override fields: rings and breakpoints come from the base chart when it is passed and valid, otherwise from `BULLSEYE_DEFAULT_RINGS` / `BULLSEYE_DEFAULT_BREAKPOINTS`.
- Override `rings` and/or `breakpoints` still replace those fields, then trim or pad to `rings` with the shared helper. Weights stay on `BULLSEYE_DEFAULT_WEIGHTS` unless overridden.
- `clampInt(..., 1, 10)` for an override ring count stays.

`computeBullseye` remains sync and receives the already resolved base from the controller. The controller loads the chart once per request through the injected service. `createBullseyeRouter` / `createBullseyeController` take `PlatformSettingsService`. `app.ts` line 350 passes the instance from line 260.

**Preview.** `BullseyePreviewResponse` gains `chart: { rings, breakpoints }` set from `getBullseyeDefaultChart()`. `previewToDisplayResult` copies `preview.chart` and drops the literal at `bullseyeDisplayUtils.ts` lines 39–42. Preview stays `bullseye.viewer` + PHI and still does not score.

**Defaults endpoint.** `GET /api/bullseye/defaults`.

Guard decision tree, copied for this route:

- Customer capability → `requireAnyFeature(dataSource, ['bullseye.viewer', 'bullseye.simulator'])`.
- Not platform-only, so not `requireOperator`.
- Response is the non-secret chart. No `requirePhiAccess()`.
- No new guard.

Response body: `{ chart: BullseyeDefaultChart }`. Same object the preview `chart` field carries. Weights are not included. No `req.audit.log` on success: this read has no PHI. A missing grant still audits `AUTHZ_FORBIDDEN` inside the existing guard. `canAccessPhi === false` still returns 200 when one of the two features is granted.

`packages/api-client` adds `bullseye.defaults()` and parses the response with the new schema. Web imports that method.

**Web.**

- Delete `DEFAULT_BULLSEYE_CONFIG` and the unused deprecated aliases in `BullseyeConfigControls.tsx`. Frequency weights still come from `BULLSEYE_DEFAULT_UI_WEIGHTS`.
- `useBullseyeDefaultsQuery` calls `client.bullseye.defaults()`. The operator panel (`BullseyeView`) and the Simulator (`BullseyeSimulatorView` and its dialog) initialize rings and breakpoints from that response. Session edits after init stay in React state and are still not saved.
- Loading: the panel or dialog shows a loading state and does not paint a ring scale. Error: a short error message and React Query retry. No client copy of 3 / 5 / 10 / 15.
- Empty or NaN rings input keeps the previous rings value. That removes both `|| 3` sites (controls line 55, dialog line 78).
- A practice user with `bullseye.viewer` and no operator session still gets the configured default on preview and compute, because the client omits `config` (`BullseyeView.tsx` lines 117–125). Non-operator `config` stays 403.
- The web `RequirePhiAccess` wrapper around `/bullseye` and `/bullseye/simulator` (`App.tsx` lines 187–194) stays. This increment does not move those routes.

Other API tasks see a settings write within the existing 60s TTL. The writing task drops its cache inside `replaceAll` / `clearAll`.

## 6. Padding

One helper in the same `@quiver/types` module as the schema, used by `resolveBullseyeConfig`, `BullseyeView`, `BullseyeSimulatorView`, `BullseyeSimulatorConfigDialog`, and the Platform settings ring-count control (so the new breakpoint input is filled and the page does not grow a private +5).

```text
next = last + (bp[n-1] - bp[n-2])
when only one breakpoint exists, step = that value
```

Worked example: `[3, 6, 10, 15]` extended by one ring → `[3, 6, 10, 15, 20]`.

A single breakpoint `[7]` extended by one → `[7, 14]`.

Shortening the ring count still `slice`s to `rings`, as `bullseyeConfig.ts` lines 47–48 do today.

Empty seed arrays and a last gap `<= 0` are open questions 4 and 5. Until those are answered, the helper is specified only for a non-empty strictly increasing list, which is what a valid setting and a pad-from-that-setting produce.

## 7. Existing saved charts and historical data

There is no stored Bullseye score and no stored per-compute config (section 1.5). Changing `bullseye.defaultChart` changes the next preview, compute, or simulate that does not send an override, once that API task's settings cache has the new value. An operator panel or Simulator session that already holds edits keeps those edits until the page loads again. A reload initializes from the new default. Historical computes cannot be re-rendered from Quiver, because Quiver never stored them.

**FEAT-28 handoff (note only, not built here).** A Care Report per-visit snapshot has to record the ring config used (`rings`, `breakpoints`, and the setting `updated_at` or another version) beside the Bullseye score, so a later change to the platform default does not rewrite old reports. No Care Report code, table, or snapshot writer in this increment.

## 8. Audit

No new action. Saves and resets go through `platform_setting.updated` and `platform_setting.cleared` (`platformSettingsInternalController.ts` lines 35–47 and 57–69).

`changes['bullseye.defaultChart']` is `{ before, after }` where each side is the stored chart object `{ rings, breakpoints }` (or the catalog fallback when no row existed). `redactDetails` keeps that object: it recurses plain objects, it does not treat `rings` or `breakpoints` as secret keys, and the breakpoint array is stored as a JSON array. A test reads the audit `details` and expects those objects, not a stringified blob.

`envOverriddenKeys` includes `bullseye.defaultChart` when the env var is set and valid, including when the operator's write is shadowed. That matches the current Suno behavior.

`GET /api/bullseye/defaults` does not write an audit row.

## 9. Replace-all PUT

`PUT /api/internal/platform-settings` stays a full-matrix replace (`replaceAll` deletes every row, then inserts every catalog key).

The strict write schema gains a required `bullseye` object. The page's `defaultValues`, `toFormValues`, and submit body gain that group beside `suno`, `workQueue`, and `noahEs`. Save sends all four groups. Zod rejects a body that omits `bullseye` or any other group, so a Bullseye edit cannot drop Suno or NOAH keys, and a Suno edit cannot drop the chart key.

The form is filled from GET, so a save rewrites every key to the value currently on screen (the effective value). Env-shadowed keys are still written and still listed in `envOverriddenKeys`. That is the current page, unchanged for the existing groups.

An old web bundle that PUTs without `bullseye` receives 400. Ship the API and the web together.

Reset still deletes every row, including the chart key, and the effective chart falls back to a valid env override or `BULLSEYE_FALLBACK_CHART`. The cleared audit row carries the chart before/after.

## 10. Docs to update (implementation run, not this PR)

This plan PR does not edit these files and does not run `pnpm updocs`.

On the implementation run, edit the source docs and run `pnpm updocs` so `apps/api/content/operator-docs/` matches:

- `docs/bullseye-clinical.md` — line 83 (who can tune breakpoints), line 113 (default 5 / 10 / 15), line 117 (`rings = 3`), line 194 (proprietary table). Say the default is the platform setting `bullseye.defaultChart`, operators edit it on Platform settings, fallback remains 3 / 5 / 10 / 15, and Simulator session edits and operator per-compute overrides still start from that default and are not saved.
- `docs/bullseye-engineering.md` — lines 233–236 (who may override), lines 274 and 297 (defaults and pad), the API section starting at line 345 (add `GET /api/bullseye/defaults` and `chart` on preview), line 442 (proprietary table). State the pad rule (last gap) and that `bullseyeConfig.ts` constants are the fallback only.
- `docs/identity-and-auth-architecture.md` §10.5 — the non-secret boundary and the catalog sentence at lines 941–943, as described in section 2.

Operator-doc pages must not link to `AGENTS.md`, `planning/*`, or `.cursor/*`. The FEAT-28 sentence belongs in the engineering doc as a handoff note.

`SHIPPED.md` is a ship-time checklist item after the increment is implemented and merged. It is not part of the plan PR or the first implementation commit.

## 11. Tests

### In

| Requirement | Where | What would fail before the change |
| --- | --- | --- |
| Zod accept and reject | `packages/types` schema test | rings 0 and 11, length mismatch, non-increasing, `<= 0`, non-numeric / non-finite rejected; `{ rings: 4, breakpoints: [3, 6, 10, 15] }` accepted. |
| Catalog lockstep | types or api test | catalog `defaultValue` for `bullseye.defaultChart` deep-equals `BULLSEYE_FALLBACK_CHART` and the `bullseyeConfig.ts` constants. |
| Invalid DB | `PlatformSettingsService` test | A row whose JSON fails the schema yields effective 3 / [5, 10, 15], source follows open question 3's resolution, a warning is recorded, and `getEffective()` resolves. |
| Invalid env | service test, with the reader | `BULLSEYE_DEFAULT_CHART='not-json'` does not throw. With no valid DB row, effective chart is the fallback and a warning is recorded. |
| Env wins | service test | Valid env JSON beats a different DB row. `sources['bullseye.defaultChart']` is `env`. |
| Padding | types unit test | `[3, 6, 10, 15]` → next `20`. One breakpoint `[7]` → next `14`. Trim still slices. |
| `resolveBullseyeConfig` | `bullseyeConfig` or engine test | A passed base `{ rings: 4, breakpoints: [3, 6, 10, 15] }` is the chart when no override is passed. An override still replaces it. Padding a short override uses the last gap, not `(n+1)*5`. Omitting the base still yields 3 / [5, 10, 15] so `bullseyeEngine.test.ts` line 28 stays green. |
| PUT validation + audit | platform-settings controller test | A chart with rings 11 returns 400 and does not call `replaceAll`. A valid chart logs `platform_setting.updated` with `changes['bullseye.defaultChart'].before` and `.after` as objects. Clear logs `platform_setting.cleared`. |
| Defaults guard | route test | No `bullseye.viewer` and no `bullseye.simulator` → 403. Viewer only → 200. Simulator only → 200. `canAccessPhi: false` with either grant → 200 and the fallback (or configured) chart. Response has no patient fields. |
| Non-operator config | existing `bullseyeController.test.ts` lines 67–81 | Stays 403. Extend the controller setup with a fake settings service so compute without `config` returns the configured default chart. |
| Web init | component or route test | Operator panel and Simulator render rings and breakpoints from a mocked `GET /api/bullseye/defaults` body, including a non-fallback chart such as 4 / [3, 6, 10, 15]. They do not render that chart when the request fails. |
| Web pad | component test | Raising rings on `[3, 6, 10, 15]` produces `20`, not `20` from a +5 formula and not `(length+1)*5` (which would be `25` from a 4-long list: `(4+1)*5 = 25`). Assert `20`. |
| Settings page | extend `PlatformSettingsRoute.test.tsx` | The Bullseye group renders, an env source shows "Overridden by environment", and save posts `bullseye` plus the other groups. |

Fixtures that embed a full settings body and must gain `bullseye` when the schema grows:

- `packages/types/src/__tests__/platformSettings.schema.test.ts` (valid object around lines 44–67)
- `apps/api/src/services/platformSettings/__tests__/PlatformSettingsService.test.ts`
- `apps/api/src/__tests__/controllers/platformSettingsInternalController.test.ts`
- `apps/web/src/__tests__/admin/platform-settings/PlatformSettingsRoute.test.tsx`

`apps/api/src/__tests__/routes/platformSettings.internal.test.ts` fakes the service. Update it only if the fake must satisfy a wider type.

`apps/web/src/__tests__/bullseye/simulator.routes.smoke.test.tsx` line 92 keeps expecting `3 rings · breakpoints 5, 10, 15 dB` by mocking the defaults response. The component under `apps/web/src/components/bullseye/` must not contain that literal. After implementation, `rg` for `[5, 10, 15]` and `(breakpoints.length + 1) * 5` under that directory finds no product source. Tests and fixtures under that tree may still mention the numbers as expected values.

Existing Bullseye engine, diagnostics, and measure-extract tests stay green. Synthetic fixtures only. No `_sandbox` or `_localdata` (**R9.9**).

### Out (do not add)

- Tests for org, practice, or user overrides.
- Tests that `radiusStep` or ring-0 highlight changed.
- Tests that frequency weights moved into settings.
- A test that a score row stored `rings`.
- A FEAT-28 snapshot test.
- A new feature-key denial distinct from the two existing keys.
- An audit assertion on successful `GET /api/bullseye/defaults`.

## 12. Out of scope

- Org, practice, or user defaults or overrides.
- Ring geometry. Equal-radius `radiusStep = maxR / (rings + 1)` at `bullseye-chart.tsx` lines 93–94 stays.
- The ring-0 highlight gap (`bullseye-chart.tsx` line 96). Engineering doc "Known gaps" stays accurate.
- Frequency weights and band ranges as settings.
- Persisting per-compute config or scores.
- A new feature flag or permission.
- Any new PHI field, PHI log, or PHI audit on the defaults read.
- FEAT-28 Care Report snapshot work, beyond the note in section 7.
- Moving `noahEs.*` env reads out of `PlatformSettingsService` into `env.ts`.
- Care and Apex apps.
- `SHIPPED.md` until the increment itself ships.
- Marking this pull request ready, merging, squashing, or pushing to `master`.

## 13. Open questions

These are unresolved. The implementation waits on Bob and Blackhat, and on Mark where a row names him. Do not guess past the proposal while implementing.

1. **Clinical sign-off (Open — Mark).** STATUS and spec row 9: does Arrow clinical need to sign off before an operator changes the proprietary thresholds? This plan does not add a sign-off workflow. Operators can save on the existing Platform settings page, which is what Mark's editing lock says. A "yes" from Mark would add a gate this plan does not contain. Leave the question open. Do not block the rest of the design on it, and do not invent an approval record.

2. **Invalid env against a valid DB row (lock vs spec).** Mark: env override follows the existing convention. Today an invalid numeric env var returns `undefined` and the DB value is used (`env.ts` lines 179–187). The spec's fallback sentence and the acceptance line "Invalid value planted directly in DB (or env)" can be read as "a set but invalid env var forces 3 / [5, 10, 15] even when the DB chart is valid." This plan follows the lock: invalid env is not an override, then a valid DB row, then the catalog fallback, with a warning. Confirm that reading.

3. **How the settings page labels an invalid stored row.** This plan omits the bad JSON from `getEffective` and serves the catalog fallback so GET does not fail schema parse and Viewer does not 500. The bad row remains until the next save or reset. Proposed source badge: `default`. Alternative: a distinct badge that a stored value was rejected, so the operator can see the row exists. Which one?

4. **Padding from an empty breakpoint list.** Not specified. A compute override may send `breakpoints: []` under today's schema. Proposed rule, pending confirmation: if the seed list is empty, start from `BULLSEYE_FALLBACK_CHART.breakpoints`, then trim or pad to `rings`. Do not invent a step from no values.

5. **Last gap `<= 0` on a session edit.** Settings save rejects a non-increasing list. The Simulator can still type breakpoints out of order, and today's UI does not run the settings rules on session drafts. Proposed: this increment does not add that validation to session edits. The pad helper is only required to implement the last-gap formula for a strictly increasing list. Confirm before coding a clamp, a refusal, or a silent arithmetic pad that could append a smaller number.

6. **Response shape confirmation.** Proposed single source is `getBullseyeDefaultChart()`. `GET /api/bullseye/defaults` returns `{ chart: { rings, breakpoints } }`. `POST /api/bullseye/preview` gains the same `chart` object. Weights stay off both. Confirm that shape before the types land.

## Implementation done bar (for the later run)

Not claimed by this pull request.

1. `@quiver/types` holds the chart type, the schema, the fallback constant, and the pad helper. No numeric id is the public handle.
2. `GET /api/bullseye/defaults` uses `requireAnyFeature` as in section 5. Settings writes stay on `requireOperator`.
3. `packages/api-client` `bullseye.defaults()` is what the web imports.
4. Operator panel, Simulator, and preview chart load, empty, and error from the API. No ring/breakpoint literal under `apps/web/src/components/bullseye/` product source.
5. Clinical, engineering, and identity §10.5 updated, then `pnpm updocs`.
6. Settings changes audit `platform_setting.updated` / `platform_setting.cleared` with chart objects in `changes` and no PHI in `details`. Preview and compute keep the existing fitting-data audit. Defaults GET does not add one.
7. The tests in section 11 fail if the guard, the client call, the fallback, or the pad rule is missing, including the denial cases.
