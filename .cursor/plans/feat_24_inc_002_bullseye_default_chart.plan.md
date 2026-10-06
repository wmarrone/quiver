---
name: FEAT-24 Increment-002 Bullseye default chart
overview: Plan only. Reviews folded through round 2 on 2026-10-06. One platform-wide Bullseye default chart, shipped in one release. No open questions for Mark.
todos:
  - id: types-json-kind
    content: Discriminated json catalog kind with a required strict Zod schema, BULLSEYE_BREAKPOINT_MAX of 200, readonly fallback, and resizeBreakpoints in @quiver/types.
    status: pending
  - id: implementation
    content: One release. Required bullseye group on PUT, tri-state env reader, one parse-on-read path, audit marker, preview.chart, GET /api/bullseye/defaults, settings group, shared resize control, and removal of web hardcodes. Engine scoring math stays unchanged.
    status: pending
  - id: docs-tests
    content: Update bullseye and identity docs, run pnpm updocs, and add the tests in section 11 including the MySQL seam, the discriminating pad, the tri-state env reader, and the engine ring-index regression.
    status: pending
isProject: false
---

# FEAT-24 Increment-002 — Bullseye configurable default chart (implementation plan)

**Status:** Plan only. Round 1 folded reviews of tip `ded47702` ([Review fold](#14-review-fold-2026-10-06)). Round 2 folds the recheck of tip `b4484f9f` and Mark's decisions M1–M4 ([Review fold round 2](#15-review-fold-round-2-2026-10-06)). Round 3 folds the recheck of tip `1242826f` ([Review fold round 3](#16-review-fold-round-3-2026-10-06)). No open questions remain for Mark. No application code until this revised plan is cleared. Mark Gidman merges. This pull request stays draft.

**Baseline:** Survey against `master` @ `09239db1` (2026-10-05, `Merge branch 'feature/feat-50-noah-es-inc-001'`). This branch includes `master` @ `eafaaa1f` (2026-10-06, NOAH ES webhook history). That commit does not change the platform-setting service, Bullseye engine, or the other backend files this plan cites. `App.tsx` line numbers below are from `eafaaa1f`. Every other line number is from `09239db1`. The spec was written against `f92fd76` (2026-09-23). NOAH ES has scalar `noahEs.*` keys in the platform-setting catalog (`packages/types/src/platformSettingsCatalog.ts` lines 140–223). `BullseyePatientPicker.tsx` changed in `eafaaa1f` and still has no ring or breakpoint default literal.

**Marks locks (these win wherever they differ from the spec):**

1. One platform-wide default in `platform_setting`. Platform operators edit it on the existing Platform settings page. No org, practice, or user overrides.
2. "Spacing" means the dB breakpoints. Chart geometry stays as it is.
3. One typed JSON key `bullseye.defaultChart = { rings, breakpoints }` with Zod validation. Two keys are acceptable only if a PR says why. This plan uses one key.
4. Fallback is 3 rings at 5 / 10 / 15. Env override follows the existing convention. Audit goes through the existing `platform_setting.updated` and `platform_setting.cleared` events.
5. The API is the only source of the default. Remove the web hardcodes.
6. When a user adds a ring, pad by the last gap between breakpoints, not +5.
7. The Care Report (FEAT-28) handoff is a note only. Do not build it here.
8. Ring and score calculation stays as it is (M4, 2026-10-06). This increment changes how many rings there are and how their dB breakpoints are spaced. It does not change `bullseyeEngine` scoring, weighted error, `ringForError`, band selection, or the weight tables. Given the same breakpoints, the engine returns the same ring index as on this baseline.

Spec Open/Confirm rows 3–8 are closed by locks 1–7. Row 9 (clinical sign-off) is closed by Mark's decision M3. The 2026-10-06 reviews closed the earlier builder questions on invalid env, the invalid-row badge, empty seeds, and last-gap padding. [Open questions](#13-open-questions) lists what Mark closed. Nothing there is still open.

## Rules this implementation exercises

Cite these in the implementation PR (**R9.11**).

- **R3.1, R3.2, R3.4, R3.5.** The defaults handler depends on the narrow port `{ getBullseyeDefaultChart(): Promise<BullseyeDefaultChart> }`, parses nothing from the client, and does not touch TypeORM. `resolveBullseyeConfig` and `resizeBreakpoints` stay pure. Json-key validation lives on the catalog schema, not in a per-key service switch. The existing multi-site catalog map stays as it is (R3.5 debt, not this increment).
- **R3.6.** The new catalog key gets a `case` in `readEnvOverride`. The `never` default stays. The case calls one generic JSON env reader.
- **R4.1, R4.5, R4.6, R4.8, R4.10.** Save rejection is `sendProblem` 400. One Zod schema in `packages/types` is composed into the platform-settings write schema. No second validator. Rebuild `@quiver/types` before API tests.
- **R4.9.** The new api-client method runs `parseWithSchema`, matching `packages/api-client/src/internalPlatformSettings.ts` lines 19–21.
- **R5.4, R5.5.** The chart type, schema, fallback constant, and pad helper live in `@quiver/types`. Resolution stays on `PlatformSettingsService`. No second settings loader.
- **R6.1.** `BULLSEYE_DEFAULT_CHART` is read only in `apps/api/src/config/env.ts`. Do not copy the `process.env` read at `PlatformSettingsService.ts` lines 302–307 (`readBoundedIntEnv` for `noahEs.*`). That read already drifts from identity §10.5 ("the service does not read `process.env` directly"). This increment does not move the NOAH readers.
- **R6.5.** Add a commented `BULLSEYE_DEFAULT_CHART` placeholder to `apps/api/.env.example`. Leave the missing `NOAH_ES_*` lines as pre-existing debt.
- **R7.1, R7.2.** There is no structured logger in `apps/api/src`. Log `BULLSEYE_DEFAULT_CHART ignored: <reason>` with `console.warn`. Reason is `too_long`, `parse`, or `schema`. Dedupe by `(key, reason)` for the process lifetime, with a test reset (**R10.7**). The warn arguments do not contain the raw env string.
- **R0.4, R0.5.** Only invalid content falls back. A database or connection error still fails the request. The brief fail-closed deploy window in section 9 is an accepted risk, recorded in the engineering doc, not a new ADR.
- **R9.10.** No migration. `value_json` is already a MySQL `json` column (`apps/api/src/migrations/1745645100075-PlatformSetting.ts` lines 8–14). `setting_key` is `varchar(64)`. `bullseye.defaultChart` is 21 characters.
- **R10.1, R10.2, R10.3, R10.7.** Tests assert outcomes, including a pad example that `+5` cannot fake. The implementation PR reports coverage. Warning tests reset dedupe state so they do not depend on order.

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

- Route: `apps/web/src/App.tsx` line 346 wraps `/admin` in `AdminGate`. Line 450 renders `AdminPlatformSettingsRoute` at `platform-settings`.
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
- Web hooks: `apps/web/src/hooks/useBullseyeCompute.ts`. Preview is PHI-gated in the hook (lines 14–24) and the viewer/simulator pages sit inside `RequirePhiAccess` (`App.tsx` lines 188–195). That web layout gate stays.
- Feature keys already exist: `packages/types/src/featureCatalog.ts` lines 13–14 (`bullseye.viewer`, `bullseye.simulator`). Both are PHI feature keys (`packages/types/src/featureAccessDecisions.ts` lines 27–33). `resolveEffectiveFeatures` sets `granted: false` with reason `phi-restricted` when `canAccessPhi !== true` (`apps/api/src/services/featureAccess/resolveEffectiveFeatures.ts` lines 52–58). An existing test locks that (`apps/api/src/__tests__/services/featureAccess/resolveEffectiveFeatures.test.ts` lines 21–36). No new key.
- `requireAnyFeature` is the existing OR guard (`apps/api/src/services/authz/featureGuards.ts`). It reads `granted` only. Unauthenticated `/api` requests are 401 (`apps/api/src/middleware/principal.ts` lines 22–31, mounted at `app.ts` line 324).
- `isOperator` is true only when `actingAsUserId == null` (`apps/api/src/services/authz/operatorAccess.ts` lines 12–13). `requireOperator` returns 403 otherwise (lines 40–60).

### 1.5 What is stored with a score

Nothing. There is no Bullseye score entity under `apps/api/src`. Compute and simulate return JSON for the request. Operator and Simulator edits live in React state (`BullseyeView.tsx` line 41, `BullseyeSimulatorView.tsx` line 34) and are sent on the next compute or simulate. They are not written to a table.

### 1.6 Deploy order

`release-prod.yml` syncs the web bundle (line 267) before migrations (line 282), the Terraform digest pin (line 318), and ECS stability (line 337). `deploy-test.yml` does the same (web line 232, migrations line 245, Terraform line 261, ECS line 278). Every release has a window where the new web bundle talks to the previous API.

## 2. Design decision — one JSON key with a required schema

**Decision:** one catalog key `bullseye.defaultChart`.

```ts
{ rings: number, breakpoints: number[] }
```

Group `bullseye`, field `defaultChart`, `valueKind: 'json'`, `envVar: 'BULLSEYE_DEFAULT_CHART'`.

Two keys (`bullseye.default_rings` plus a JSON array) are not used. One object keeps the length invariant inside a single Zod schema and a single audit before/after. Mark's lock prefers one key.

### Catalog type

`PlatformSettingDefinition` becomes a discriminated union on `valueKind`.

- Scalar kinds (`string`, `number`, `boolean`) stay as they are. They do not gain a schema in this increment. Planted scalar rows are still coerced by `flatToPayload` today. That stays out of scope.
- `valueKind: 'json'` requires `schema` (a Zod schema) and a `defaultValue` of that schema's output type. A json entry with no schema is a compile error.

`bullseye.defaultChart` references `bullseyeDefaultChartSchema` and `BULLSEYE_FALLBACK_CHART`. The write schema, the GET meta schema, the env reader, and the DB read all use that same schema object.

The catalog header says json values are closed, schema-validated, non-secret structures: strict objects of numbers, booleans, or enums. Credentials, tokens, and URLs that carry secrets are never json settings. Identity §10.5 lines 941–943 gain the same sentence, name `bullseye.defaultChart`, and stop saying the catalog is four Suno keys. Both pages are on the operator-docs manifest (`apps/api/src/operatorDocs/manifest.ts`).

### Read path

`loadDbRows` takes each `value_json` as `unknown`. A json key is `def.schema.safeParse`d before the value is used. That is the only parse. `getBullseyeDefaultChart()` is a plain accessor over `getEffective()`, the same shape as `getNoahEs()`. It does not parse again.

What leaves the loader:

- A schema success becomes the typed chart on the effective payload and in `storedValues`.
- A schema failure maps that key in `storedValues` to `{ invalid: true, reason: 'schema' }`. `diffStored` compares that marker to the validated after-value. The raw row is never copied into the audit and never deep-compared. The driver value stays `unknown` until `safeParse`. Domain chart types appear only after that check.

`diffStored` keeps `!==` for scalars. Json keys use one generic deep-equal (`node:util` `isDeepStrictEqual`) on validated values only. A no-op save of the same chart records no `changes` entry for that key.

Only invalid content falls back to the catalog default. A thrown database or connection error propagates. Compute, simulate, preview, and the defaults route do not serve the fallback because Aurora blipped (**R0.4**).

`rejectedSources` on the GET meta payload records sources that were present and failed the key schema. Shape: `Partial<Record<PlatformSettingKey, ('database' | 'env')[]>>`. `sources` stays the place the effective value came from (`env`, `database`, or `default`). The GET meta schema and the PUT schema both compose `bullseyeDefaultChartSchema`. PUT requires the `bullseye` group: `z.object({ defaultChart: bullseyeDefaultChartSchema }).strict()` (section 9). GET always includes `bullseye` and `rejectedSources`. Both are required on the meta schema. Do not make that schema `.passthrough()`.

### Where the pieces live

New module `packages/types/src/bullseye/defaultChart.ts`, next to `remGainMath.ts`. The bullseye module does not import the platform-settings catalog. The catalog imports the bullseye module.

Exports:

- `bullseyeDefaultChartSchema` (`.strict()`)
- `BULLSEYE_BREAKPOINT_MAX`, which is `200` (Mark, 2026-10-06)
- `BULLSEYE_FALLBACK_CHART` and the derived breakpoint tuple, deeply readonly (`as const` and `readonly number[]`)
- `resizeBreakpoints`

`bullseyeConfig.ts` defines `BULLSEYE_DEFAULT_RINGS` and `BULLSEYE_DEFAULT_BREAKPOINTS` from the fallback constant. It does not copy the literal. `resolveBullseyeConfig` keeps spreading a copy so a caller cannot mutate the shared fallback.

The settings page does not grow a JSON textarea. One shared rings-and-breakpoints control (section 5) renders this key. The source badge and the rejected-source badge sit on `bullseye.defaultChart`.

One release changes these together: catalog, payload types, both settings schemas, the new chart module, `PlatformSetting.ts`, `PlatformSettingsService.ts`, `env.ts`, the bullseye controller and router, `app.ts` wiring, api-client, the web hardcodes and settings group in section 5, and the fixtures in section 11.

### Canonical fallback

`BULLSEYE_FALLBACK_CHART` is `{ rings: 3, breakpoints: [5, 10, 15] }`. The catalog `defaultValue` is that constant. A test asserts the catalog default, the `bullseyeConfig.ts` constants, and `BULLSEYE_FALLBACK_CHART` are the same chart. `env.ts` does not embed a second numeric fallback.

## 3. Validation

`bullseyeDefaultChartSchema` rules:

- `.strict()`. An extra key, including `weights`, is rejected rather than stripped. Refinement issues use `path: ['breakpoints', index]` so the settings form can point at the input.
- `rings`: integer, minimum 1, maximum 10.
- `breakpoints`: length === `rings`, every value a finite number `> 0` and `<= BULLSEYE_BREAKPOINT_MAX`, strictly increasing (`>`). Integers are not required. Zod 4 `z.number()` already rejects `NaN` and `Infinity`.

`BULLSEYE_BREAKPOINT_MAX` is `200`. Mark confirmed that number on 2026-10-06. Operators will set lower charts in practice. Settings save, env parse, and DB read all use this schema, so the cap applies to all three. The constant lives in `@quiver/types` so a later change is one edit.

Save rejection is HTTP 400 problem+json and the stored row is unchanged on the next read:

- rings `0` or `11`, or any non-integer
- length mismatch
- a non-increasing list, including equals
- a value `<= 0` or above the cap
- a non-numeric entry
- an extra key

Read path for Viewer, Simulator, preview, compute, and defaults:

- Unset key → catalog fallback. `sources` is `default`. `rejectedSources` does not list the key.
- Invalid stored JSON (null, string, array, extra key, length mismatch, non-increasing, `<= 0`, over the cap) → the row is rejected. Effective value is the catalog fallback unless a valid env override wins. `rejectedSources` includes `database`. The read is 200. A deduped warning logs the key and `schema`.
- Invalid env is not an override. A valid DB row still applies. `sources` is `database` (or `default` when no valid row exists). `rejectedSources` includes `env`. This matches section 4. An invalid env value does not by itself force the fallback over a valid row.

The settings page badge, when `rejectedSources` lists the key:

- Stored row rejected and effective source `default`: amber "Stored value invalid. Using default."
- Stored row rejected and effective source `env`: amber "Stored value invalid. Using environment."
- Env rejected and effective source `database`: amber "Environment value invalid. Using stored value."
- Env rejected and effective source `default`: amber "Environment value invalid. Using default."
- Both rejected: both lines. Effective source is `default`.
- When the stored row is rejected, add "Saving this form replaces the stored value." Saving does not clear an invalid env var.

Per-request `config.breakpoints` on compute and simulate (`bullseyeController.ts` lines 16–22) gains `.max(10)` and each value is bounded to `[-BULLSEYE_BREAKPOINT_MAX, BULLSEYE_BREAKPOINT_MAX]`. Order is not enforced on that array. Eleven breakpoints, or a value outside the bound, is 400. Non-operator `config` on compute stays 403 when the body is otherwise valid. Schema failure is 400 before the operator check, which matches today's `safeParse`-then-authorize order. `weights` stays an open record. That is pre-existing and out of scope.

## 4. Env override

Name: `BULLSEYE_DEFAULT_CHART`.

Shape: `{"rings":4,"breakpoints":[3,6,10,15]}`. Not wrapped in another key.

`readJsonEnvOverride(envVar, schema)` in `apps/api/src/config/env.ts` is the only reader. It returns a tri-state:

```ts
readJsonEnvOverride<T>(envVar: string, schema: ZodType<T>):
  | { kind: 'unset' }
  | { kind: 'ok'; value: T }
  | { kind: 'rejected'; reason: 'too_long' | 'parse' | 'schema' }
```

`ok.value` is the schema output, so callers do not cast it. The `bullseye.defaultChart` switch case passes `def.envVar` and `def.schema`. Memoize the parse on the raw string so repeated `getEffective` calls do not reparse.

- Unset or empty → `{ kind: 'unset' }`. No warning.
- Length greater than 1024 characters → `{ kind: 'rejected', reason: 'too_long' }` before `JSON.parse`.
- `JSON.parse` failure → `{ kind: 'rejected', reason: 'parse' }`.
- Schema failure, including a breakpoint above `BULLSEYE_BREAKPOINT_MAX` → `{ kind: 'rejected', reason: 'schema' }`.
- Valid object → `{ kind: 'ok', value }`. Source is `env` even when the value equals the catalog default.

The generic `readEnvOverride` json case maps `ok` to `value` and every other kind to `undefined`. Precedence and `envOverriddenKeys` stay on that collapsed result, so an invalid env var is still not an override. `getEffective` lists `env` in `rejectedSources` from `kind: 'rejected'` on the same tri-state. It does not read `process.env` (**R6.1**). The warning fires from that rejected result.

Warning text is `BULLSEYE_DEFAULT_CHART ignored: <reason>`. The arguments do not include the raw value. Dedupe and the test reset are in the rules section.

Precedence stays: valid env, else valid DB, else catalog fallback `3 / [5, 10, 15]`.

The page keeps the existing "Overridden by environment" badge when `sources` is `env`. Inputs stay editable. A save still writes the row, and a valid env var keeps shadowing it until the var is cleared. An invalid env var is the rejected-source badge in section 3, not the override badge.

Document the variable as a comment in `apps/api/.env.example` with the fallback JSON as the example. It is not a secret (**R6.7**). Deployed environments leave it unset, which is the same set of values (**R6.6**).

## 5. API as the only source

### Resolution

`getBullseyeDefaultChart()` returns the effective chart from the single parse above.

`resolveBullseyeConfig` stays synchronous (**R3.4**). It takes an optional base chart:

- No override: rings and breakpoints come from the base when it is passed, otherwise from the fallback constants.
- Override `rings` and/or `breakpoints` replace those fields. Resize goes through `resizeBreakpoints`. The seed is the base chart, or `BULLSEYE_FALLBACK_CHART` when the caller has no base.
- Weights stay on `BULLSEYE_DEFAULT_WEIGHTS` unless overridden.
- `clampInt(..., 1, 10)` for an override ring count stays.

`computeBullseye` stays sync and receives the base from the controller. The controller loads the chart once per request through the narrow port `{ getBullseyeDefaultChart(): Promise<BullseyeDefaultChart> }`. `createBullseyeRouter` takes that port. `app.ts` passes the existing `PlatformSettingsService` instance, which already has the method. Tests pass a plain object.

**Ring calculation is unchanged (M4).** Do not edit `calcEar`, `ringForError`, highlight-band selection, weight normalization, `BULLSEYE_DEFAULT_WEIGHTS`, or the band tables. `ringForError` (`bullseyeEngine.ts` lines 51–57) stays: a non-positive total error returns `0`; otherwise the first index whose breakpoint is greater than or equal to the error; otherwise `breakpoints.length`. The caller (lines 134–135) still forces ring `0` when `totalError` is `0` or there is no highlight band. `resolveBullseyeConfig` may change only the breakpoint list it returns: the platform default, and last-gap padding when a list is shorter than the ring count. Given the same breakpoints, `computeBullseye` returns the same `highlight.ring` and the same weighted errors as on `09239db1`. The per-request length and magnitude checks in section 3 reject a body before the engine runs. They do not change the math for a body that still passes.

`POST /api/bullseye/simulate` and `POST /api/bullseye/compute` with no `config` resolve against `getBullseyeDefaultChart()`. A present `config` still overrides, subject to section 3. Simulate continues to allow any `bullseye.simulator` user to send `config`. Compute still rejects non-operator `config` with 403.

### Preview and defaults

`BullseyePreviewResponse` gains `chart: { rings, breakpoints }` from `getBullseyeDefaultChart()`. Preview stays `bullseye.viewer` plus PHI and still does not score.

`GET /api/bullseye/defaults` returns `{ chart: BullseyeDefaultChart }`. Weights are not included. The response schema is `.strict()` on both the envelope and the chart. The api-client parses it with `parseWithSchema`, so an extra field fails the client parse.

Guard:

- Customer capability → `requireAnyFeature(dataSource, ['bullseye.viewer', 'bullseye.simulator'])`.
- Not platform-only, so not `requireOperator`.
- The body is the non-secret chart. Do not add `requirePhiAccess()`.
- No new guard.
- Do not change `PHI_FEATURE_KEYS`, `resolveEffectiveFeatures`, or the guard. Both Bullseye keys are PHI features, so a principal with `canAccessPhi === false` is denied 403 (`phi-restricted`) even when a checklist row names the key. That matches the web `RequirePhiAccess` wrapper (`App.tsx` lines 188–195). The builder must not weaken that gate to make this route return 200.

No success audit. The value is global and has no org or patient identifiers. A missing grant still audits `AUTHZ_FORBIDDEN` inside the existing guard. No session is 401.

Response header: `Cache-Control: private, no-store`.

### Web

The same release removes the web hardcodes:

- Delete `DEFAULT_BULLSEYE_CONFIG` and the unused deprecated aliases. Weights still come from `BULLSEYE_DEFAULT_UI_WEIGHTS`.
- One controlled rings-and-breakpoints component, used by `BullseyeConfigControls`, `BullseyeSimulatorConfigDialog`, and the Platform settings group. It takes value and `onChange`. Empty or NaN rings keep the previous rings value. A non-finite breakpoint keeps the previous breakpoint. That removes both `|| 3` sites. `resizeBreakpoints` runs in the rings change handler, not in a `useEffect`.
- The control sets `min` and `max`. Settings inputs accept `(0, BULLSEYE_BREAKPOINT_MAX]`. Simulator and operator session edits accept `[-BULLSEYE_BREAKPOINT_MAX, BULLSEYE_BREAKPOINT_MAX]`. A value outside that range does not update the draft, and the control shows an inline "breakpoint out of range" message for that check alone. Breakpoints outside the simulate and compute bound are HTTP 400 (section 3). The client does not relabel every simulate or compute 400 with that message. Those responses stay the generic invalid-request problem unless the failure is the breakpoint bound.
- Query key `['bullseye', 'defaults']`, in a small key factory following `apps/web/src/lib/financial/queryKeys.ts`. `staleTime` about 60 seconds. Settings save and reset invalidate it in addition to `['platformSettings']`. Org switch already clears the cache through `resetAllQueries`.
- The operator panel and the Simulator initialize from that query. Loading shows a loading state and does not paint a ring scale. Error shows a short message and React Query retry. No client copy of 3 / 5 / 10 / 15.
- `previewToDisplayResult` copies `preview.chart`.
- Session edits after init stay in React state and are still not saved.
- A practice viewer still omits `config` (`BullseyeView.tsx` lines 117–125). The web `RequirePhiAccess` wrapper stays.

Other API tasks see a settings write within the existing 60s TTL. The writing task drops its cache inside `replaceAll` / `clearAll`.

## 6. Padding

One pure function, `resizeBreakpoints(list, rings, seed)`:

- `list` is the current breakpoint array. Callers may pass values the settings schema would reject (`0`, negatives, duplicates). The API schema already limits simulate and compute arrays to length 10 and to `[-BULLSEYE_BREAKPOINT_MAX, BULLSEYE_BREAKPOINT_MAX]`.
- `rings` is an integer 1–10, clamped by the caller as today.
- `seed` is required and is a schema-valid chart. The helper has no hidden fallback. `resolveBullseyeConfig` passes the base chart, or `BULLSEYE_FALLBACK_CHART` when there is no base. The web and the settings page pass the chart they loaded.

Rules:

- Output length is always `rings`.
- A longer list is trimmed with `slice`. Leading values are kept.
- Values carried over from `list` are never rewritten, including values the cap would reject on a save.
- An empty `list` starts from `seed.breakpoints`, then the same trim or pad runs. Example: seed `[3, 6, 10, 15]`, `rings: 5`, list `[]` → `[3, 6, 10, 15, 20]`. `rings: 2` → `[3, 6]`.
- `rings === list.length` returns a copy of `list`.
- The helper does not throw.

Step, when appending one value to a non-empty working list:

- If the list has at least two values and `last - prev` is finite and `> 0`, that gap is the step.
- If the list has one value and that value is finite and `> 0`, that value is the step.
- Otherwise the step is the seed's step: the seed's last gap, or the seed's single value. A schema-valid seed always has a finite step `> 0`. For the fallback seed that step is 5, because the fallback is `[5, 10, 15]`, not because the helper hardcodes 5.

`candidate = last + step`.

Append rule. This is Bob's overflow case reconciled with the cap. Appended values are always finite and `<= BULLSEYE_BREAKPOINT_MAX`. Carried values are not clamped.

1. If `candidate` is finite, `candidate > last`, and `candidate <= BULLSEYE_BREAKPOINT_MAX`, append `candidate`.
2. Otherwise, if `last` is finite and `last < BULLSEYE_BREAKPOINT_MAX`, append `BULLSEYE_BREAKPOINT_MAX`. The result is still strictly above `last`.
3. Otherwise append `BULLSEYE_BREAKPOINT_MAX`. This is the cap guard. It replaces "append `last`" so a huge or non-finite `last` is not copied into the appended slot. The appended value can equal `last` when the carried value is already at or above the cap, or when the working list already ends at the cap, including a cap that rule 2 just appended. A second append after `[190, 199]` therefore repeats `200`.

Examples with seed `[5, 10, 15]` (seed step 5), extending by one ring:

| Working list | Appended | Result |
| --- | --- | --- |
| `[3, 6, 10, 15]` | `20` (gap 5) | `[3, 6, 10, 15, 20]` |
| `[3, 6, 10, 17]` | `24` (gap 7) | `[3, 6, 10, 17, 24]` |
| `[5, 10, 10]` | `15` (gap is 0, so seed step) | `[5, 10, 10, 15]` |
| `[10, 20, 5]` | `10` (gap is negative, so seed step) | `[10, 20, 5, 10]` |
| `[5, 10, 0]` | `5` | `[5, 10, 0, 5]` |
| `[0]` | `5` | `[0, 5]` |
| `[190, 199]` | `200` (208 would exceed the cap, and 199 is below it) | `[190, 199, 200]` |
| `[1e308]` | `200` | `[1e308, 200]` |

`[190, 199]` at 4 rings → `[190, 199, 200, 200]`. The second append hits rule 3 because the working list already ends at an appended `200`.

`[3, 6, 10, 17] → 24` is the case a hardcoded `+5` cannot fake (`+5` yields 22, `(n+1)*5` yields 25). Every appended value is finite, so its JSON is never `null`. Callers pass finite breakpoints: Zod 4 at the API, and the shared control keeps the previous breakpoint when the input is not finite. Carried values are still not rewritten.

Session edits do not gain the settings schema. The Simulator can still hold a non-increasing draft. The helper defines the pad for that draft. The settings form still rejects that draft on save. Duplicates at the cap are rejected inline on the settings page. Raising rings on a chart that already ends at `200` produces `[200, 200]` (or a longer run of `200`), and the form will not save it until the operator edits the repeated value. That rejection is intended. The `[200] → [200, 200]` case is pinned in section 11.

## 7. Existing saved charts and historical data

There is no stored Bullseye score and no stored per-compute config (section 1.5). Changing `bullseye.defaultChart` changes the next preview, compute, or simulate that does not send an override, once that API task's settings cache has the new value. An operator panel or Simulator session that already holds edits keeps those edits until the page loads again. The ring index for a given breakpoint list does not change (M4).

**FEAT-28 handoff (note only, not built here).** A Care Report per-visit snapshot has to record the ring config used (`rings`, `breakpoints`, and the setting `updated_at` or another version) beside the Bullseye score, so a later change to the platform default does not rewrite old reports. No Care Report code, table, or snapshot writer in this increment.

## 8. Audit

No new action. Saves and resets go through `platform_setting.updated` and `platform_setting.cleared`.

When the stored chart is schema-valid, `changes['bullseye.defaultChart']` is `{ before, after }` and each side is `{ rings, breakpoints }`. `redactDetails` keeps that object.

When the stored row fails the schema, `storedValues` holds `{ invalid: true, reason: 'schema' }` and that marker is `before`. PUT and DELETE both use it. They do not write the raw JSON into `audit_log`. `diffStored` compares the marker to the validated after-value. `null`, a string, an array, a short object, extra nested keys, and a large array do not throw, and none of them are deep-compared as charts.

The `before` image can be up to 60 seconds stale. `replaceAll` and `clearAll` take it from `loadDbRows()`, which serves the 60-second cache and is read outside the write transaction (`PlatformSettingsService.ts` lines 257, 275, 285–289). That is pre-existing. This increment does not change it, and it is not a gate.

A no-op PUT of the current valid chart omits `bullseye.defaultChart` from `changes`.

`envOverriddenKeys` includes `bullseye.defaultChart` only when the env var is set and valid.

`GET /api/bullseye/defaults` does not write a success audit row. Guard denials still do.

## 9. Replace-all PUT and deploy

`PUT /api/internal/platform-settings` stays one replace-all. `bullseye` is required again, the same as `suno`, `workQueue`, and `noahEs`.

The group schema is `z.object({ defaultChart: bullseyeDefaultChartSchema }).strict()`. It is not `.optional()`, `.nullish()`, or `.partial()`. `defaultChart` is required inside the group. These bodies are each HTTP 400, and the stored row is unchanged:

- the body has no `bullseye` key
- `bullseye: null`
- `bullseye: {}`
- `bullseye: { defaultChart: null }`
- an extra key inside the group
- an unknown top-level key

`replaceAll` still deletes every row and inserts one row per catalog key inside the existing transaction (`PlatformSettingsService.ts` lines 252–272). `value_json` is `NOT NULL`. Every inserted value is present, because the body includes every group. There is no omitted-key path: no `DELETE … WHERE setting_key NOT IN (…)`, and no `changes` scope that skips a key. An omitted `bullseye` never reaches `replaceAll`, because the schema rejects it first.

`DELETE` still deletes every row, including an invalid chart row, and audits the marker as `before` and the catalog fallback as `after`.

A save of the other groups still writes their effective values, including env-shadowed ones. That existing behavior is unchanged. Per-group PATCH, or writing only dirty groups, is future work. Revisit when a fifth group lands or when two operators clobber each other.

### One release

API and web ship in one pull request and one release (M1, Mark, 2026-10-06). There is no API-then-web split.

Both pipelines still publish the web bundle before ECS is stable (section 1.6). During that roll the new web talks to the previous API. `GET /api/bullseye/defaults` is 404, preview has no `chart`, and the new strict settings GET parse fails, so the Platform settings page shows its load error and cannot save or reset (`apps/web/src/routes/admin/platform-settings/index.tsx` lines 209–216). After the new API is up, a tab still on the previous bundle fails that same strict GET, because the response now includes `bullseye` and `rejectedSources`, until the operator refreshes. A stale settings tab that has already loaded the form can still press Save. The required `bullseye` group makes that PUT a 400. Refresh is the fix. A stale tab's Reset still succeeds: DELETE has no body, clears every catalog row, and is audited as today. Mark accepts this. The window is short, and nobody uses Bullseye in production yet. Do not loosen the server PUT. Do not make the GET meta schema `.passthrough()`. Publishing the web bundle before ECS does change what that bundle can load until the new API is serving. Once Bullseye has production users, any later release that changes this web/API contract needs a compatibility path. That revisit is recorded in the engineering doc (section 10).

## 10. Docs to update (implementation run, not this PR)

This plan PR does not edit these files and does not run `pnpm updocs`. The implementation updates them in the same release. Operators read `/admin/docs`, and the settings group ships with the API.

- `docs/bullseye-clinical.md` — lines 83, 113, 117, and 194. The default is `bullseye.defaultChart`. Operators edit it on Platform settings. Fallback remains 3 / 5 / 10 / 15. Simulator session edits and operator per-compute overrides start from that default and are not saved. Ring and score calculation is unchanged. No clinical sign-off step.
- `docs/bullseye-engineering.md` — lines 233–236, 274, 297, the API section from line 345, and line 442. Add `GET /api/bullseye/defaults`, `chart` on preview, the resize rule, the breakpoint cap of 200, the required PUT group, and the FEAT-28 sentence. State that `bullseyeConfig.ts` constants are the fallback only, and that scoring (`calcEar`, `ringForError`, bands, weights) is unchanged. Record the accepted deploy window from section 9, including that a stale tab which already loaded settings can Save and receive 400 until refresh. Revisit trigger: once Bullseye has production users, any release that changes this web/API contract needs a compatibility path, or the SPA-after-ECS pipeline order. One rollback line: rolling the API back past this slice after a chart is saved drops that row on the next settings save, and the audit row will not name it.
- `docs/identity-and-auth-architecture.md` §10.5 — the non-secret json boundary and the catalog sentence at lines 941–943.

Operator-doc pages do not link to `AGENTS.md`, `planning/*`, or `.cursor/*`.

`SHIPPED.md` waits until this increment has shipped. It is not part of the plan PR.

## 11. Tests

### In

| Requirement | Where | Outcome that fails before the change |
| --- | --- | --- |
| Zod accept and reject | `packages/types` schema test | Rings 0 and 11, length mismatch, non-increasing, non-numeric, and an extra key are rejected. Accept `{ rings: 4, breakpoints: [3, 6, 10, 15] }`, `{ rings: 1, breakpoints: [200] }`, and `{ rings: 2, breakpoints: [0.5, 200] }`. Reject `[0]`, `[-0.5]`, and `[200.5]`. Issue paths hit `breakpoints[i]`. Zod 4 rejects `NaN` and `Infinity`. |
| Catalog json contract | catalog test | Every json key has a schema, `.strict()` rejects an unknown key, `JSON.stringify(defaultValue).length <= 1024`, and no field name matches the audit sensitive-key pattern (`password`, `token`, `secret`). A json catalog entry with no `schema` fails to compile. Assert that with `// @ts-expect-error` or `expectTypeOf`, not by constructing a valid entry. |
| Catalog lockstep | types or api test | Catalog `defaultValue` deep-equals the readonly fallback and the `bullseyeConfig.ts` constants. |
| Invalid stored row | service test | Each of length mismatch, non-increasing, `<= 0`, a scalar, a string, an extra key, `null`, an array, and a large array, with the env var unset: effective chart is the fallback, `rejectedSources` for the key is exactly `['database']`, GET satisfies the meta schema, and the defaults route is 200 with the fallback. |
| Junk on write | controller or service test | With a stored row of `null`, `"x"`, `[1, 2]`, `{ rings: 3 }`, extra nested keys, or a 10k-element array, PUT of a valid chart and DELETE return 204, the audit `before` is `{ invalid: true, reason: 'schema' }`, and the warning has only the key and the reason. |
| Env tri-state | `env.ts` unit test | Unset or empty returns `{ kind: 'unset' }`. A valid object returns `{ kind: 'ok', value }`. Over 1024 characters, invalid JSON, and a schema failure each return `{ kind: 'rejected', reason }` with `too_long`, `parse`, or `schema`. `readEnvOverride` maps `ok` to the value and the other two kinds to `undefined`. The service test does not read `process.env`. |
| Invalid env | service test | `BULLSEYE_DEFAULT_CHART` longer than 1024 characters, or not JSON, with no DB row: effective fallback, `rejectedSources` for the key is exactly `['env']`, and `console.warn` arguments do not contain the raw string. With the variable unset and no row, the key is absent from `rejectedSources`. |
| Invalid env plus valid DB | service test | Effective chart is the DB chart, `sources` is `database`, and `rejectedSources` for the key is exactly `['env']`. |
| Valid env plus invalid DB | service test | `sources` is `env`, and `rejectedSources` for the key is exactly `['database']`. |
| Env wins | service test | Valid env JSON beats a different valid DB row. The key is absent from `rejectedSources`. |
| DB error | service test | A thrown query error rejects `getEffective` and `getBullseyeDefaultChart`. It does not return the fallback. |
| Resize | types unit test | `[3, 6, 10, 15]` → next `20`. `[3, 6, 10, 17]` → next `24`. Seed `[5, 10, 15]`: `[5, 10, 10]` → `15`, `[10, 20, 5]` → `10`, `[0]` → `[0, 5]`. Empty list uses the seed, then trims or pads. Trim keeps the leading values. Equal length is a copy. Output length is always `rings`. `[190, 199]` appends `200`. `[190, 199]` at 4 rings → `[190, 199, 200, 200]`. `[200]` → `[200, 200]`. `[1e308]` appends `200`. `[-200, -100]` at 4 rings → `[-200, -100, 0, 100]`, finite values each `<= 200`. Appended values are finite, so their JSON is never `null`. |
| `resolveBullseyeConfig` | config or engine test | A passed base `{ rings: 4, breakpoints: [3, 6, 10, 15] }` is the chart when no override is passed. An override replaces it. A short override pads with the last gap (`[3, 6, 10, 17]` plus one ring → `24`). An empty override breakpoint list seeds from the base, not from a hardcoded 5, unless the base is absent. Omitting the base still yields 3 / [5, 10, 15] so `bullseyeEngine.test.ts` line 28 stays green. |
| Engine ring index | `bullseyeEngine.test.ts` | Characterization of the `09239db1` engine, and the implementation PR says so. Prototype fixture: `highlight.totalError` is `toBeCloseTo(20.26881, 5)`, band `high`, sign `under`. Default `[5, 10, 15]` → ring `3`. `{ rings: 2, breakpoints: [3, 8] }` → ring `2`. Both are past the last breakpoint. Interior: `{ rings: 3, breakpoints: [10, 25, 40] }` → ring `1`, and `{ rings: 4, breakpoints: [1, 2, 30, 50] }` → ring `2`. Boundary, with `T` that pinned total error: `{ rings: 3, breakpoints: [5, T, 40] }` → ring `1`, and `{ rings: 3, breakpoints: [5, T − ε, 40] }` → ring `2`, for a small positive `ε` with `5 < T − ε < T`. Every list has `length === rings`, so nothing pads. The test fails if the interior `<=` comparison or the length fallback changes. |
| PUT validation | controller test | Rings 11, an extra key on the chart object, and a breakpoint above the cap return 400, a following read still shows the previous stored chart, `replaceAll` is not called, and no `platform_setting.updated` audit row is written. |
| No-op save | controller or service test | PUT of the current chart omits `bullseye.defaultChart` from `changes`. |
| Required group | controller test | Each of these is 400 and the stored row is unchanged: missing `bullseye`, `bullseye: null`, `bullseye: {}`, `{ defaultChart: null }`, an extra key inside the group, and an unknown top-level key. `replaceAll` is not called, and no `platform_setting.updated` audit row is written. |
| Audit | controller test | A real change logs `platform_setting.updated` with chart objects. Clear logs `platform_setting.cleared`. |
| Defaults guard | route test | No session → 401. Neither feature → 403 and an `AUTHZ_FORBIDDEN` audit row. `canAccessPhi: false` with either grant named → 403 and that audit. Viewer only, with PHI → 200. Simulator only, with PHI → 200. Body matches the strict `{ chart }` schema. Response header includes `Cache-Control: private, no-store`. |
| Simulate and compute without config | controller test | Both return the chart from the port, not the hardcoded 3 / [5, 10, 15], when the port returns 4 / [3, 6, 10, 15]. |
| Simulate bounds | controller test | Accept exactly 10 breakpoints that include `-200` and `200`. Reject `-200.5`, `200.5`, and 11 entries. A simulate whose config is `[-200, -100]` at 4 rings returns finite breakpoints `<= 200`, no `null` in the response JSON, and `highlight.ring <= rings`. |
| Non-operator config | existing test lines 67–81 | A valid `config` from a non-operator stays 403. |
| Impersonating operator | route test | PUT and DELETE `/api/internal/platform-settings` with `actingAsUserId` set are 403. |
| MySQL seam | `tests/integration/` | PUT a chart and GET returns the same object. Plant an invalid row with SQL. `GET /api/bullseye/defaults` is 200 with the fallback, and the settings GET lists `database` in `rejectedSources`. |
| Web init | web test | Operator panel and Simulator render a mocked non-fallback chart. They show the error state when the request fails. The smoke test awaits the defaults load and still expects `3 rings · breakpoints 5, 10, 15 dB` from the mock. |
| Web pad | web test | Raising rings on `[3, 6, 10, 17]` produces `24`. |
| Settings page | web test | The rejected-row badge renders. Raising rings uses the discriminating example. A non-increasing entry shows the inline error on that breakpoint input. A breakpoint above 200, and a repeated `200` after adding a ring at the cap, each show an inline error and do not save. A session breakpoint outside `[-200, 200]` shows the control's own "breakpoint out of range" message. An unrelated simulate or compute 400 does not use that message. Save posts every group, including `bullseye`. An env source still shows "Overridden by environment". |

Coverage: the implementation PR reports `vitest --coverage` for `packages/types/src/bullseye/*` at or above 90% lines and 90% branches, and states the line and branch numbers for the changed `PlatformSettingsService` and `env.ts` paths. There is no repo coverage gate yet (**R9.3**, **R10.3**).

Fixtures that embed a full settings body must include the required `bullseye` group: `packages/types/src/__tests__/platformSettings.schema.test.ts`, `PlatformSettingsService.test.ts`, `platformSettingsInternalController.test.ts`, and `apps/web/src/__tests__/admin/platform-settings/PlatformSettingsRoute.test.tsx`. A body that omits `bullseye` is one of the 400 cases above.

After this release, `rg` for `[5, 10, 15]` and `(breakpoints.length + 1) * 5` under `apps/web/src/components/bullseye/` finds no product source. Tests under that tree may still mention the numbers as expected values.

Existing Bullseye engine, diagnostics, and measure-extract tests stay green. Synthetic fixtures only. No `_sandbox` or `_localdata` (**R9.9**).

### Out (do not add)

- Tests for org, practice, or user overrides.
- Tests that `radiusStep` or the ring-0 highlight changed.
- A test that expects `calcEar`, `ringForError`, band selection, or the weight tables to change.
- A test that a settings GET from before this slice (no `bullseye`, no `rejectedSources`) still parses.
- Tests that frequency weights moved into settings, or that the open `weights` record grew a bound.
- A test that a score row stored `rings`.
- A FEAT-28 snapshot test.
- A new feature key.
- A success-audit assertion on `GET /api/bullseye/defaults`.
- A test that changes `PHI_FEATURE_KEYS` or `isOperator`.
- Scalar DB rows validated on read.

## 12. Out of scope

- Org, practice, or user defaults or overrides.
- Ring geometry. Equal-radius `radiusStep = maxR / (rings + 1)` at `bullseye-chart.tsx` lines 93–94 stays.
- The ring-0 highlight gap (`bullseye-chart.tsx` line 96).
- Bullseye scoring math (M4). `calcEar`, `ringForError`, highlight-band selection, weight normalization, `BULLSEYE_DEFAULT_WEIGHTS`, and the band tables stay as they are on `09239db1`. Only the number of rings and the breakpoint spacing become configurable.
- Frequency weights and band ranges as settings. The open per-request `weights` record stays as it is.
- Persisting per-compute config or scores.
- A new feature flag or permission. Any edit to `PHI_FEATURE_KEYS`, `resolveEffectiveFeatures`, or the feature guard.
- A PHI field on the defaults response, or a success audit of that read.
- FEAT-28 Care Report work, beyond the note in section 7.
- Moving `noahEs.*` env reads into `env.ts`.
- Validating scalar platform settings on read.
- Per-group PATCH.
- Reordering `release-prod.yml` or `deploy-test.yml` so the SPA syncs after ECS.
- Care and Apex.
- `SHIPPED.md` until this increment has shipped.
- A clinical sign-off workflow. Mark closed that on 2026-10-06 (M3).
- Marking this pull request ready, merging, squashing, or pushing to `master`.

## 13. Open questions

None. Mark closed the remaining questions on 2026-10-06. Nothing else in this plan is unresolved.

- **M1. One release.** API and web ship together (section 9). The short fail-closed deploy window is accepted. There is no API-then-web split.
- **M2. Cap.** `BULLSEYE_BREAKPOINT_MAX` is 200. Operators will set lower charts in practice.
- **M3. Clinical sign-off.** Not required. The default is configurable, so there is no clinical validation step and no sign-off workflow. Operators save on the existing Platform settings page. Audit still records the actor and the before/after chart.
- **M4. Ring calculation.** Unchanged (section 5 and section 12). Only the number of rings and the breakpoint spacing become configurable.

## Implementation done bar (for the later run)

Not claimed by this pull request. One implementation covers all seven items.

1. `@quiver/types` holds the chart type, the strict schema, the readonly fallback, the cap of 200, and `resizeBreakpoints`. No numeric id is the public handle.
2. `GET /api/bullseye/defaults` uses `requireAnyFeature` as in section 5. Settings writes stay on `requireOperator`.
3. `packages/api-client` `bullseye.defaults()` is what the web imports.
4. Operator panel, Simulator, and preview chart load, empty, and error from the API. No ring/breakpoint literal under `apps/web/src/components/bullseye/` product source.
5. Clinical, engineering, and identity §10.5 updated, then `pnpm updocs`, in the same change. The engineering page includes the rollback sentence in section 10.
6. Settings changes audit `platform_setting.updated` / `platform_setting.cleared`. Invalid stored rows audit the marker, not the raw value. Preview and compute keep the existing fitting-data audit. Defaults GET does not add a success audit.
7. The tests in section 11 fail if the guard, the PHI denial, the client parse, the fallback, the required `bullseye` group, the env tri-state, the resize rule, or the unchanged ring index is missing.

## 14. Review fold (2026-10-06)

Reviewed tip: `ded47702`. Ford PASS with gaps. Blackhat CHANGES NEEDED (0 critical, 0 high). Bob changes-needed. The table below is the round-1 record. Round 2 (section 15) supersedes the two-release and optional-group rows (G5, B4) and closes the three questions this section left with Mark: clinical sign-off, the cap of 200, and the API-then-web split.

| ID | Where it landed |
| --- | --- |
| G1 | Section 5. Simulate and compute without `config` use `getBullseyeDefaultChart()`. Section 11 tests both. |
| G2 | Section 3 read path now matches section 4. Invalid env is ignored. A valid DB row applies. |
| G3 | Section 6. `resizeBreakpoints` is total: finite appended values, no throw, no `NaN`, no `Infinity`, no JSON `null`. |
| G4 | Section 6. An empty list seeds from the caller-supplied chart. The fallback chart is the seed only when the caller has no base. |
| G5 | Section 9, with B4. Optional `bullseye` on PUT. API release, then web release. |
| BH-24-2-1 | Section 5 and the section 11 defaults row. `canAccessPhi === false` is 403. Do not change `PHI_FEATURE_KEYS`, the resolver, or the guard. |
| BH-24-2-2 | Section 2 read path and section 8. Raw driver values are `unknown`. Schema runs before any compare. Audit `before` is `{ invalid: true, reason: 'schema' }`. Section 11 covers junk rows on PUT and DELETE. |
| BH-24-2-3 | Sections 3 and 6. Cap constant, simulate `.max(10)` and magnitude bound, appended values finite and `<=` the cap. The step itself follows B2 (seed step), not "last value, else hardcoded 5". Extreme-input tests are in section 11. The number 200 is Mark's open question 2. |
| BH-24-2-4 | Section 2 catalog type. Json entries require a strict schema, used for DB read, env read, write, and the validated audit value. Catalog test is in section 11. |
| BH-24-2-5 | Section 4. Reject over 1024 characters before parse. Same chart schema. Warning is a reason code only. Section 11 asserts invalid env plus a valid DB row, and that the warning has no raw value. |
| BH-24-2-6 | Section 11 negative rows: defaults 401, 403 plus audit when neither feature, 403 without PHI, strict response schema, impersonating operator 403 on settings PUT and DELETE, extra chart field 400, over-cap breakpoint 400, 11 simulate breakpoints 400. |
| I-1 | Section 5. `Cache-Control: private, no-store` on `GET /api/bullseye/defaults`. |
| I-2, I-3 | No plan change. Rate limiting is unnecessary. `express.json()` already caps bodies at 100 kB. |
| I-4, I-5 | Section 12. Scalar read validation and the open `weights` record stay out of scope. |
| I-6 | Clinical sign-off stays open question 1. Deploy order is section 9, not a security control. |
| B1 | Section 2. Discriminated union, one generic parse, accessor with no second parse, generic deep-equal on validated values, DB errors propagate, GET and PUT share the chart schema. |
| B2 | Section 6, including the cap reconciliation in the append rule and the pinned examples. |
| B3 | Section 3. `rejectedSources`, the amber badges, reads stay 200, deduped warning. |
| B4 | Section 9. Optional group, two releases, tradeoff recorded, per-group PATCH left as future work. The branch split is open question 3. |
| B5 | Section 11, including `[3, 6, 10, 17] → 24`, the pad edges, the invalid-row matrix, the env/DB matrix, the no-op audit, outcome assertions on rejected saves, PUT without `bullseye`, simulate without config, the MySQL test, the inline settings error, and the 90% coverage report. |
| OQ3 (builder) | Closed by B3. The effective source is not labeled `default` when a bad row exists. |
| OQ4 (builder) | Closed by G4 and B2. Seed is the configured chart. |
| N1 | Section 5 web slice. One control. Resize in the change handler. |
| N2 | Section 5. Named defaults query key, invalidated on settings save and reset, stale time about 60 seconds. |
| N3 | Section 5. Controller takes `{ getBullseyeDefaultChart }`. |
| N4 | Section 3. `.strict()` and `breakpoints[i]` issue paths. |
| N5 | Section 4 and the rules list. Memoized parse, resettable warning dedupe. |
| N6 | Section 2. Deeply readonly fallback, and `resolveBullseyeConfig` keeps spreading a copy. |
| N7 | Section 9. Per-group PATCH is future work, with the revisit trigger. |
| N8 | Rules list. The catalog still has a switch and flat maps. Only the JSON env read is generic. |
| N9 | Rules list and section 1's R9.10 note. The key is 21 characters. |

Bob's "if `last + step` is not finite, append `last`" and Blackhat's "clamp appended values to the cap" are one rule in section 6: appended values stay finite and at or below `BULLSEYE_BREAKPOINT_MAX`. A carried value is not rewritten. The helper does not append `1e308` or `Infinity`.

## 15. Review fold round 2 (2026-10-06)

Reviewed tip: `b4484f9f`. Blackhat recheck: BH-24-2-1 through BH-24-2-6 and I-1 stay closed. Bob re-ack: B1–B5 and N1–N9 stay where section 14 says they landed. Mark's M1–M4 win where they differ from those reviews. Bob's second-round notes are numbered NB-1 through NB-8 here so they do not collide with round-1 N1–N9.

| ID | Where it landed |
| --- | --- |
| M1 | Section 9. One pull request, one release, API and web together. The API-then-web split is removed from section 9 and from section 13. The brief fail-closed window (new web against the previous API during the ECS roll, and a stale tab failing the strict settings GET until refresh) is an accepted risk. The plan does not say that publishing the web bundle before ECS changes nothing. |
| M2 | Sections 2, 3, and 6. `BULLSEYE_BREAKPOINT_MAX` is 200, confirmed. Removed from section 13. Operators will set lower charts in practice. |
| M3 | Section 13. Clinical sign-off is closed. No validation step and no workflow. |
| M4 | Lock 8, section 5, section 11, and section 12. Scoring math is unchanged. The engine test pins the current ring index for the same breakpoints. |
| BH-24-2-7 | Moot. M1 makes `bullseye` required, so there is no omitted-group path. `replaceAll` stays one delete-all and insert-all transaction. The optional-group delete scope, insert list, and `changes` scope are not implemented. |
| BH-24-2-8 | Sections 3, 9, and 11, adapted. The group is required `z.object({ defaultChart }).strict()`. Missing `bullseye`, `bullseye: null`, `bullseye: {}`, `{ defaultChart: null }`, an extra key inside the group, and an unknown top-level key are each 400 with the stored row unchanged. |
| BH-24-2-9 | Section 9. The "changes nothing" sentence is replaced with the fail-closed window Mark accepted. The server PUT stays strict. The GET meta schema is not `.passthrough()`. |
| Bob NB1 | Moot under M1. `bullseye` and `rejectedSources` may be required on the meta schema. The stale-tab parse failure is the accepted window in section 9. No pre-slice GET parse test. |
| Bob NB2 | Section 4 and section 11. `readJsonEnvOverride` returns `{ kind: 'unset' }`, `{ kind: 'ok', value }`, or `{ kind: 'rejected', reason }`. The service fills `rejectedSources` from that result and does not read `process.env`. The generic `readEnvOverride` json case maps `ok` to the value and the other kinds to `undefined`. Tests cover all three kinds. |
| Bob NB-1 | Section 6 rule 3, and the 4-ring example `[190, 199]` → `[190, 199, 200, 200]` in sections 6 and 11. `[200]` → `[200, 200]` is in section 11. |
| Bob NB-2 | Section 6. Duplicates at the cap are rejected inline on the settings page. That is intended. |
| Bob NB-3 | Section 6. The no-`null` claim covers appended values. Callers pass finite breakpoints. |
| Bob NB-4 | Section 5. The shared control has `min` and `max` and an inline "breakpoint out of range" message. Settings use `(0, 200]`. Session edits use `[-200, 200]`. |
| Bob NB-5 | Moot under M1. Docs ship with the single release. There is no API-first window in which the settings group is missing. |
| Bob NB-6 | Sections 2 and 8. `storedValues` maps a rejected row to the marker, and `diffStored` compares that marker. The garbled generic-JSON sentence is removed. |
| Bob NB-7 | Moot under M1. There is no API-first window for a later additive field on `GET /api/bullseye/defaults`. |
| Bob NB-8 | Section 11. A json catalog entry with no schema fails to compile, asserted with `@ts-expect-error` or `expectTypeOf`. |
| I-7 | Section 8, note only. A stale audit `before` from the 60-second cache is pre-existing. Not a gate. |
| I-8 | Section 10. One engineering-doc sentence: rolling the API back past this slice after a chart is saved drops that row on the next settings save, and the audit will not name it. |

## 16. Review fold round 3 (2026-10-06)

Reviewed tip: `1242826f`. Blackhat: CLEAR WITH NITS. Implementation is acceptable from a security standpoint. Bob: one blocking item (RB1). This branch includes `master` @ `eafaaa1f` by merge. Round 2's engine-row wording is strengthened here. No open questions.

| ID | Where it landed |
| --- | --- |
| Bob RB1 | Section 11 engine row. Pin `totalError` at `toBeCloseTo(20.26881, 5)`. Keep the two past-the-end cases (rings `3` and `2`). Add `[10, 25, 40]` → ring `1` and `[1, 2, 30, 50]` → ring `2`. Boundary: `[5, T, 40]` → ring `1` and `[5, T − ε, 40]` → ring `2`. Expected values are the `09239db1` engine. Each list has `length === rings`, so nothing pads. |
| Bob N1 | Baseline and the `App.tsx` citations. After the merge, `RequirePhiAccess` for Bullseye is lines 188–195, `AdminGate` is line 346, and `platform-settings` is line 450. Other cited files are unchanged from `09239db1`. |
| Bob N2 | Sections 9 and 10. The engineering doc records the accepted deploy window and the revisit trigger: once Bullseye has production users, a web/API contract change needs a compatibility path, or the SPA-after-ECS pipeline order. A stale tab that already loaded settings can Save and get 400 until refresh. |
| Bob N3 | Section 11 service rows. `rejectedSources` is exact: no entry when unset, `['database']` only for an invalid row with unset env, `['env']` only for an invalid env. |
| Bob N4 | Section 4. `readJsonEnvOverride<T>` so `ok.value` is `T`. |
| Bob N5 | Section 5 and the settings-page test. "Breakpoint out of range" is the control's own range check, not every simulate or compute 400. |
| BH-24-2-10 | Section 11. Settings schema accepts `[200]` and `[0.5, 200]` and rejects `[0]`, `[-0.5]`, and `[200.5]`. Simulate accepts 10 entries including `-200` and `200`, and rejects `-200.5`, `200.5`, and 11 entries. `[-200, -100]` at 4 rings stays finite and `<= 200`, with no `null` in the simulate JSON and `highlight.ring <= rings`. |
| BH-24-2-11 | Section 11 PUT validation and Required group rows. On 400, `replaceAll` is not called and no `platform_setting.updated` row is written. |
| I-9 | Acknowledged. Rejected settings saves are not audited. That is pre-existing. BH-24-2-11 pins it. No new audit action. |
| I-10 | Section 9. A stale tab's Reset still succeeds and clears every catalog row, audited as today. Intended. |
| I-11 | Same as Bob N1. `App.tsx` citations are from `eafaaa1f`. |
