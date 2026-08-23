---
name: Platform settings DB
overview: Add a typed, audited `platform_setting` table and resolver service with TTL cache, an operator-only internal API, and an admin UI—initially backing the four Suno API tunables today read from env vars, with env retained as local/emergency override.
todos:
  - id: types-catalog
    content: Add platformSettingsCatalog.ts (root) + api/platformSettings.ts DTOs + schemas/platformSettings.ts Zod, named re-exports in index.ts, schema test in __tests__
    status: pending
  - id: db-migration
    content: Add PlatformSetting entity + entities/index.ts barrel export, migration 1745645100075 in src/migrations (…073/…074 are the org-scoped secret migrations; confirm the number is still free before writing it), register both in data-source.ts arrays
    status: pending
  - id: resolver-service
    content: Implement PlatformSettingsService (env > DB > default, 60s TTL cache, clearCache, getSunoClientOptions) with unit tests
    status: pending
  - id: internal-api
    content: Add platformSettingsInternalController (service-injected, no TypeORM), mount GET/PUT/DELETE on the internal router with requireOperator, audit actions file, api-client module
    status: pending
  - id: wire-cdr
    content: Construct the service in app.ts, thread through MountAuthDomainRoutesDeps, replace the four env reads in CdrHarvestService and the test-connection path in orgEhrConnectionController
    status: pending
  - id: admin-ui
    content: Add /admin/platform-settings route in App.tsx under AdminGate, nav link in navRegistry.tsx, react-query v5 + sonner page
    status: pending
  - id: docs
    content: Update cdr-ingest-and-clinical-review-operations.md and identity-and-auth-architecture.md §10 (new 10.5), run pnpm updocs
    status: pending
isProject: false
---

# Database-backed platform settings

> **Status:** unstarted. Refreshed against the codebase on 2026-08-21 — every path, default,
> and pattern below was verified against current code. Nothing named "platform setting" exists
> in the repo yet; the only reference is the `todo.md` entry pointing at this plan.

## Goal

Operators can change **global operational tunables** (starting with the Suno partner API client
settings) **without a Terraform apply or an ECS task replacement**. Running API tasks pick up
changes within a short TTL, with no redeploy.

**In scope (v1):** the generic platform-settings machinery, plus migrating the four Suno API
helpers in [`apps/api/src/config/env.ts`](apps/api/src/config/env.ts) off direct call-site reads.

**Out of scope (v1):**

- Per-org settings — those belong on [`OrgEhrConnection`](apps/api/src/entities/OrgEhrConnection.ts).
- Feature flags — those are `FeatureDefault` / `OrgFeatureGrant`, administered at
  `/admin/feature-access`. Platform settings is **not** a second authorization surface, and no
  key in this catalog may gate access to anything (`AGENTS.md` hard lines).
- Infra identity vars (Cognito, base URLs, cookies, DB) — they stay in ECS env / Terraform per
  [`docs/identity-and-auth-architecture.md`](docs/identity-and-auth-architecture.md) §10.1.

### Storage boundary — what must never go in `platform_setting`

`value_json` is **plaintext by construction**, and every value in this table is readable by any
operator in an admin UI. That is the feature, not an oversight. It also means the table has a
hard boundary, which matters more now that the repo is moving sensitive values out of Secrets
Manager and into KMS-encrypted columns
([`staff_and_employment_module_a2d533fd.plan.md`](.cursor/plans/staff_and_employment_module_a2d533fd.plan.md),
`crypto-kms` todo). Once `EncryptedFieldService` exists and encrypted-in-DB is routine, "just put
the API key in platform settings, the UI is already there" becomes an easy and wrong suggestion.

Four destinations, and a value belongs to exactly one:

| Value | Destination | Why |
| --- | --- | --- |
| Non-secret global tunable (this plan) | `platform_setting`, plaintext | Operator-visible on purpose; cardinality is single-digit |
| Platform-scoped secret — session secret, DB credentials, Cognito app client | Secrets Manager | One per environment; rotation and CloudTrail matter more than per-read cost |
| Org-scoped secret with bounded cardinality — `org_ehr_connection` bearer token, `auth_domain` OIDC client secret | Secrets Manager | One per org; explicitly staying put per the staff/employment plan |
| Per-record secret with unbounded cardinality — IWMS portal passwords, staff SSN | KMS-encrypted column via `EncryptedFieldService` | Cost scales per row, and staff must be able to reveal the value |

**Rule for this table:** if a future catalog key needs a secret value, it stores a *pointer* — a
Secrets Manager name resolved through `SecretsLoader` — never the secret itself. Enforce this
structurally rather than by review: the catalog definition type in §2 admits only non-secret
scalars, so a secret-bearing key is not expressible without someone widening the type, which is
a visible diff. Say so in the doc comment on the catalog.

Two consequences worth stating so nobody re-derives them:

- **`SecretsLoader` is not going away**, so §"Cache behavior" below still mirrors a live pattern.
  It shrinks to platform-scoped and one-per-org secrets, which is the same scope this feature
  occupies.
- **No collision with the crypto migration, but the call sites have moved.** §5 wires this
  service through `CdrHarvestService` and `orgEhrConnectionController`, which are also where the
  bearer token is read. ADR-0005 has since moved that token off Secrets Manager into
  `org_ehr_connection.bearer_token_ciphertext`, so the call is now
  `getOrgEhrBearerTokenPlaintext(encryptedFields, orgSlug, ciphertext)` and
  `bearerTokenSecretArn` no longer exists. The two changes still touch adjacent lines without
  contending for the same design — re-read those files before editing them.

## Architecture

```mermaid
flowchart LR
  subgraph readPath [Read path at runtime]
    Consumer[CdrHarvestService / test connection]
    Resolver[PlatformSettingsService]
    Cache[TTL cache 60s]
    DB[(platform_setting)]
    Env["config/env.ts getters"]
    Defaults["@quiver/types catalog defaults"]
    Consumer --> Resolver
    Resolver --> Cache
    Cache --> DB
    Resolver --> Env
    Resolver --> Defaults
  end
  subgraph writePath [Write path]
  OperatorUI[Admin Platform Settings UI]
  InternalAPI["PUT /api/internal/platform-settings"]
  OperatorUI --> InternalAPI
  InternalAPI --> DB
  InternalAPI --> Audit[audit_log]
  InternalAPI --> Cache
  end
```

### Resolution precedence (per key)

1. **Environment variable**, if explicitly set — same variable names as today, so local dev and
   break-glass ops keep working without a DB write.
2. **DB row** in `platform_setting`, if present.
3. **Catalog default** from `@quiver/types` — the same values `env.ts` falls back to today.

Two constraints on how step 1 is implemented:

- The service **must not read `process.env` directly** (`R6.1` — `process.env` appears only in
  `config/env.ts`). Env access goes through the existing getters.
- Today's getters *cannot distinguish "unset" from "set to the default"* — they return the
  fallback either way. Add a small set of `readSunoApi*Override(): T | undefined` helpers in
  `config/env.ts` that return `undefined` when the variable is absent or empty. The existing
  `getSunoApi*()` functions stay as-is (they become the fallback layer used by nothing but the
  resolver, and by any code not yet migrated), so this is additive, not a breaking change
  (`R5.6`).

### Cache behavior

Mirror the structural pattern of [`SecretsLoader`](apps/api/src/services/secrets/SecretsLoader.ts):
an in-memory map, a deadline per entry, and a `clearCache()` used both as a test hook and an
emergency bust. **Do not copy its TTL** — `SecretsLoader` defaults to 5 minutes; platform
settings should default to **60s**, constructor-overridable, because the point of the feature is
that an operator sees the effect of a change during an incident. `clearCache()` is called
in-process on a successful PUT/DELETE.

One `SELECT * FROM platform_setting` per refresh — the key set is single-digit, so there is no
reason to cache per key.

**Multi-task caveat, state it in the docs:** the cache is per API task. With more than one ECS
task, a write busts only the writing task's cache; the others converge within the TTL. That is
the accepted tradeoff (`R0`), and 60s is what makes it acceptable.

**Harvest caveat:** `CdrHarvestService` builds a `SunoClient` once per harvest kind at the start
of a run. A mid-run change applies to the next run, not the current one.

---

## 1. Schema and entity

**Table `platform_setting`**

| Column                      | Type             | Notes                                             |
| --------------------------- | ---------------- | ------------------------------------------------- |
| `setting_key`               | `varchar(64)` PK | Stable catalog id, e.g. `suno.apiBaseUrl`         |
| `value_json`                | `json` NOT NULL  | Typed per key by the Zod schema at the API edge   |
| `created_at` / `updated_at` | `datetime(3)`    | TypeORM `@CreateDateColumn` / `@UpdateDateColumn` |

`json` columns are established in this schema — see `AuthDomain.provider_config`,
`OrgEhrConnection.harvest_state`, `AuditLog.details`. `value_json` is plaintext and stays
plaintext; see the storage boundary above for what that excludes.

**No soft-delete column.** The `AGENTS.md` soft-delete hard line covers the org graph, grants,
and audit-adjacent rows. A settings row is a value, not a relationship, and every change is
captured in `audit_log`, so a delete here loses nothing.

**Entity:** [`apps/api/src/entities/PlatformSetting.ts`](apps/api/src/entities/PlatformSetting.ts) (new).
Export it from the barrel at [`apps/api/src/entities/index.ts`](apps/api/src/entities/index.ts).

**Migration:** `apps/api/src/migrations/1745645100075-PlatformSetting.ts` — create table only,
**no seed rows** (an empty table means catalog defaults, which avoids per-environment seed drift).

Three facts about migrations that earlier revisions of this plan got wrong:

- Migrations live in **`apps/api/src/migrations/`**, not `apps/api/src/db/migrations/`.
- The next free number is **`1745645100075`**. `…073` (`AddOrgScopedSecretCiphertext`) is
  registered and `…074` (`DropOrgScopedSecretArns`) sits on disk marked
  `@migration-unregistered` pending the ADR-0005 backfill — the number is taken either way.
- `1745645100075` is also what
  [`staff_and_employment_module_a2d533fd.plan.md`](staff_and_employment_module_a2d533fd.plan.md)
  claims. Whichever plan lands first takes it; check `src/migrations/` and update the loser
  rather than assuming the number in either plan is still free.

Note that `1745645100036-ArrowSpeechIndexViewerFeature.ts` also exists on disk unregistered —
a pre-existing orphan unrelated to this work. Do not "fix" it here and do not let it confuse the
numbering.

[`apps/api/src/db/data-source.ts`](apps/api/src/db/data-source.ts) registers entities and
migrations as **explicit imported arrays**, not globs. Add the entity to the `entities: [...]`
array (line ~180) and the migration class to `migrations: [...]` (line ~246). Missing either one
is the classic way this lands green locally and fails in a deployed environment.

---

## 2. Typed catalog in `@quiver/types`

The previous revision put Zod in `packages/types/src/api/`. That is wrong under `R4.5`: `api/`
holds plain TypeScript DTOs, and every Zod schema lives in `packages/types/src/schemas/`.
Three files:

- [`packages/types/src/platformSettingsCatalog.ts`](packages/types/src/platformSettingsCatalog.ts)
  — keys, defaults, labels, help text, validation bounds. Mirror the shape of
  [`ehrSystems.ts`](packages/types/src/ehrSystems.ts) and
  [`featureCatalog.ts`](packages/types/src/featureCatalog.ts): a `const` array of definition
  records, a `PLATFORM_SETTING_KEYS` tuple, a derived key union type, and a `BY_KEY` map.
- [`packages/types/src/api/platformSettings.ts`](packages/types/src/api/platformSettings.ts)
  — request/response DTO types only.
- [`packages/types/src/schemas/platformSettings.ts`](packages/types/src/schemas/platformSettings.ts)
  — Zod (v4). Follow `schemas/featureAccess.ts` conventions: `camelCase` + `Schema` suffix,
  `*RequestSchema` for API bodies, `.strict()` on every object.

**v1 keys** — these map 1:1 to the existing env vars and to the current `env.ts` fallbacks:

| Key                        | Env override                      | Default                  | Validation                    |
| -------------------------- | --------------------------------- | ------------------------ | ----------------------------- |
| `suno.apiBaseUrl`          | `SUNO_API_BASE_URL`               | `https://prod.suno.tech` | HTTPS URL, strip trailing `/` |
| `suno.pageDelayMs`         | `SUNO_API_PAGE_DELAY_MS`          | `1000`                   | int ≥ 0                       |
| `suno.maxRetries`          | `SUNO_API_MAX_RETRIES`            | `5`                      | int > 0                       |
| `suno.rateLimitMaxRetries` | `SUNO_API_RATE_LIMIT_MAX_RETRIES` | `12`                     | int > 0                       |

> The default for `suno.pageDelayMs` is **1000**, not 300. The earlier plan predates a change to
> `getSunoApiPageDelayMs()`. The catalog default must equal the `env.ts` fallback exactly, or
> deploying this feature silently changes harvest pacing. Add a types-package test that asserts
> the catalog defaults match the documented values, so the two cannot drift unnoticed.

**Tier-2 candidates, deliberately not in v1** (all currently env-only in `config/env.ts`; add
them once the machinery is proven, one at a time, each with its own catalog entry):
`SUNO_NOAH_PATIENT_BATCH_SIZE` (10), `SUNO_NOAH_DECODE_TIMEOUT_MS` (5000),
`SUNO_APPOINTMENT_BACKFILL_EARLIEST_EPOCH` (~5 years ago), `DOCUMENTS_URL_TTL_SECONDS` (300),
`VCP_PLANNER_PRECOMPUTE_TRAILING_MONTHS` (13). Guest session/kiosk TTLs
(`GUEST_SESSION_MAX_AGE_MS`, `GUEST_KIOSK_GRANT_TTL_MS`) are session-security parameters — leave
them in env and out of an operator-editable UI.

Export from [`packages/types/src/index.ts`](packages/types/src/index.ts) with **explicit named
re-exports**; `export *` is prohibited in a package barrel (`R5.2`). Follow the existing
convention of separate `export type { … } from './api/…'` and `export { …Schema } from './schemas/…'` blocks.

**API shape (nested, operator-friendly):**

```ts
type PlatformSettingsPayload = {
  suno: {
    apiBaseUrl: string
    pageDelayMs: number
    maxRetries: number
    rateLimitMaxRetries: number
  }
  // future groups: harvest, documents, …
}

type PlatformSettingsMetaPayload = PlatformSettingsPayload & {
  sources: Record<PlatformSettingKey, 'env' | 'database' | 'default'>
}
```

`GET` returns **effective** values plus `sources`, so the UI can badge a field that env is
currently overriding — otherwise an operator saves a value, sees no effect, and files a bug.

`PUT` accepts a full `PlatformSettingsPayload` and replaces every catalog key in the DB. This
matches the "save the matrix" mental model already established by feature-access defaults and
has fewer edge cases than a partial PATCH. If a partial update is ever wanted, `R4.7` requires
the PATCH schema to reject an empty body.

`DELETE` clears all rows, reverting to env/defaults.

Schema test at `packages/types/src/__tests__/platformSettings.schema.test.ts`, following the
`*.schema.test.ts` naming and the `safeParse` structure of
[`orgs.schema.test.ts`](packages/types/src/__tests__/orgs.schema.test.ts).

---

## 3. `PlatformSettingsService`

**New:** [`apps/api/src/services/platformSettings/PlatformSettingsService.ts`](apps/api/src/services/platformSettings/PlatformSettingsService.ts)

Plain-argument, plain-return, no `Request`/`Response`, no status codes (`R3.4`):

- `getEffective(): Promise<PlatformSettingsMetaPayload>` — merge env / DB / defaults and compute
  `sources`.
- `getSunoClientOptions(): Promise<{ baseUrl; maxRetries; maxRateLimitRetries; pageDelayMs }>` —
  the thin helper CDR code calls. Shape it to what `SunoClient`'s constructor already takes so
  call sites become a spread.
- `replaceAll(payload): Promise<{ changes: Record<PlatformSettingKey, { before, after }> }>` —
  one transaction: delete all rows, insert validated rows, `clearCache()`. Returns the diff so
  the controller can put it in the audit `details`.
- `clearAll(): Promise<{ changes: … }>` — delete all rows, `clearCache()`, return the diff.
- `clearCache(): void` — test hook and emergency bust.

Persistence lives here, not in the controller (`R3.2`). Take the `DataSource` in the constructor.

---

## 4. Internal operator API

**Controller:** [`apps/api/src/controllers/platformSettingsInternalController.ts`](apps/api/src/controllers/platformSettingsInternalController.ts)

Follow [`featureAccessInternalController.ts`](apps/api/src/controllers/featureAccessInternalController.ts)
for HTTP shape — `parseBody` from `apps/api/src/util/zodBody.ts`, `sendProblem` on failure
(`R4.1`), `204` on write, `req.audit.log(action, principal)` — but **do not copy its dependency
shape**. That controller takes a bare `DataSource` and queries directly, which is a known `R3.2`
violation (CRAFT-009) that new controllers must not reproduce. This factory takes
`{ platformSettings: PlatformSettingsService }`.

- `GET /api/internal/platform-settings` → `200` with the meta payload
- `PUT /api/internal/platform-settings` → validate, `replaceAll`, `204`, audit
- `DELETE /api/internal/platform-settings` → `clearAll`, `204`, audit

**Audit actions.** Add [`apps/api/src/audit/platformSettingsAuditActions.ts`](apps/api/src/audit/platformSettingsAuditActions.ts)
following the dotted-string constant object in
[`cdrAuditActions.ts`](apps/api/src/audit/cdrAuditActions.ts) — preferred over the inline
SCREAMING_SNAKE strings feature-access uses:

```ts
export const PLATFORM_SETTINGS_AUDIT_ACTIONS = {
  updated: 'platform_setting.updated',
  cleared: 'platform_setting.cleared',
} as const
```

`resourceType: 'platform_setting'`, `resourceId: 0` (the feature-access convention for a
resource with no numeric PK). `details` carries `{ mode: 'replace', changes: { key: { before, after } } }`.
No PHI is involved, but these are operator configuration changes and are audited regardless
(identity §8).

**Routes.** There is no generic `createInternalRouter` — `/api/internal/*` is served entirely by
[`createInternalAuthDomainsRouter`](apps/api/src/routes/authDomains.ts) (line 63), which already
mounts both auth-domain and feature-access routes despite its name. Two options:

1. Add the three routes there, matching what feature-access already did.
2. Rename it to `createInternalRouter` and update the one call site in `app.ts`.

Option 2 is the honest name and is a two-line change; take it unless it collides with in-flight
work. Either way the deps type is `MountAuthDomainRoutesDeps` (defined in `authDomains.ts`, not
`orgs.ts`), which gains `platformSettings: PlatformSettingsService`.

**Guard:** `requireOperator()` per route, from
[`apps/api/src/services/authz/operatorAccess.ts`](apps/api/src/services/authz/operatorAccess.ts) —
the same `const operator = requireOperator()` pattern used by every existing internal route. This
is platform-only administration, so `requireOperator` is correct per the `AGENTS.md` guard tree.
No `requirePhiAccess` — the payload has no PHI.

**Api client:** [`packages/api-client/src/internalPlatformSettings.ts`](packages/api-client/src/internalPlatformSettings.ts),
following [`internalFeatureAccess.ts`](packages/api-client/src/internalFeatureAccess.ts): export a
`createInternalPlatformSettingsApi(client: ApiRequester)` factory, declare
`readonly internalPlatformSettings: InternalPlatformSettingsApi` on
[`ApiClient`](packages/api-client/src/client.ts), and assign it in the constructor. Route the
`GET` response through `parseWithSchema` from
[`packages/api-client/src/parseResponse.ts`](packages/api-client/src/parseResponse.ts) with the
schema from `@quiver/types` (`R4.9`) — this is a new module, so there is no reason to add to the
31 that skip validation.

---

## 5. Wire consumers (stop reading Suno env at the call site)

| File                                                                                      | Change                                                                                                                                                          |
| ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`app.ts`](apps/api/src/app.ts)                                                           | Construct `new PlatformSettingsService(dataSource)` once next to `secrets`; add it to the `authDomainRouteDeps` object (~line 247) that already feeds three routers |
| [`authDomains.ts`](apps/api/src/routes/authDomains.ts)                                    | Add `platformSettings` to `MountAuthDomainRoutesDeps`; mount the three internal routes                                                                          |
| [`CdrHarvestService.ts`](apps/api/src/services/cdr/CdrHarvestService.ts)                  | Add `platformSettings` to `CdrHarvestServiceDeps`; replace the **four** inline `new SunoClient({ baseUrl: getSunoApiBaseUrl(), … })` sites (~396, ~584, ~660, ~746) with the resolved options. Keep the existing `createSunoClient?` test hook |
| [`orgEhrConnectionController.ts`](apps/api/src/controllers/orgEhrConnectionController.ts) | Test-connection (~line 433) currently builds `new SunoClient({ baseUrl, token })` with **no** retry or page-delay options. Use the resolved options so "test connection" exercises the same client configuration as a real harvest |
| [`orgs.ts`](apps/api/src/routes/orgs.ts)                                                  | No signature change needed — `createOrgsRouter(d: DataSource \| MountAuthDomainRoutesDeps)` picks up the new dep through the union                                |

`orgEhrConnectionController` constructs `new CdrHarvestService(deps)` internally, so once the
deps object carries `platformSettings` both paths are covered by one thread-through.

---

## 6. Admin UI

**Route:** `/admin/platform-settings`. Register in [`apps/web/src/App.tsx`](apps/web/src/App.tsx)
as a `<Route>` under the existing `<AdminGate />` block (~line 276), with a static top-level
import — routes are eagerly imported here, there is no `React.lazy` pattern to follow.

**Nav:** the link goes in
[`apps/web/src/shells/navRegistry.tsx`](apps/web/src/shells/navRegistry.tsx), **not**
`ShellSelector.tsx` as the earlier plan said. Add an entry to `OPERATOR_NAV_LINKS` under the
existing `'access-control'` section, next to "Feature access". Operator sections are gated by
`shell === 'operator' && principal.homeIsAdmin` in
[`buildFeatureNavGroups.ts`](apps/web/src/shells/buildFeatureNavGroups.ts) — there is no feature
key to add, and adding a *new* section key would mean touching `NavSectionKey` in `@quiver/types`,
which this change does not need.

**Page:** [`apps/web/src/routes/admin/platform-settings/index.tsx`](apps/web/src/routes/admin/platform-settings/index.tsx)

Follow [`DefaultsEditor.tsx`](apps/web/src/routes/admin/feature-access/DefaultsEditor.tsx):

- React Query v5 — `useQuery({ queryKey: ['platformSettings'], queryFn: () => client.internalPlatformSettings.get() })`
- `useMutation` + `queryClient.invalidateQueries` on success
- `toast` from **sonner**
- Form primitives from `@quiver/core-ui/components/ui/*` (`field`, `input`, `label`, `button`,
  `dialog`); `react-hook-form` + `@hookform/resolvers/zod` against the schema from `@quiver/types`
- Four fields, with label and help text read from the catalog metadata rather than hardcoded
- Badge each field whose `sources[key] === 'env'` as "Overridden by environment", and disable or
  visibly warn on it — saving a value that env will win over is the single most likely support
  ticket this page generates
- "Reset to defaults" → `DELETE` behind a confirm dialog
- Loading / empty / error states (done-bar item 4)

Optional: link to this page from the EHR connection panel help text.

---

## 7. Documentation

- [`docs/cdr-ingest-and-clinical-review-operations.md`](docs/cdr-ingest-and-clinical-review-operations.md)
  — lines 9–10 and 153 currently document `SUNO_API_BASE_URL`, `SUNO_API_PAGE_DELAY_MS`, and
  `SUNO_API_RATE_LIMIT_MAX_RETRIES` as the tuning mechanism. Rewrite those to point at
  **Platform admin → Platform settings**, keeping the env vars documented as the break-glass
  override.
- [`docs/identity-and-auth-architecture.md`](docs/identity-and-auth-architecture.md) §10
  ("Configuration & runtime", subsections 10.1–10.4 today) — add **10.5 Platform settings**:
  the table, the internal API paths, the env > DB > default precedence, the 60s per-task cache
  and its multi-task implication, and the audit actions.
- Both files are already in the operator-docs manifest
  ([`apps/api/src/operatorDocs/manifest.ts`](apps/api/src/operatorDocs/manifest.ts)), so **no
  manifest change is needed** — just run `pnpm updocs` (done-bar item 5).
- Operator-facing note to include in the ops page: a change is visible within ~60 seconds, and
  an in-flight harvest run finishes on the values it started with.

**ADR:** not required. Nothing here adds a datastore or a stack dependency. If the env-wins
precedence turns out to be contentious, record it in the accepted-tradeoff register rather than
opening `docs/adr/0005-*`.

---

## 8. Testing checklist

Vitest everywhere. `R10.1` is the bar: each test must fail against the current code.

- **`PlatformSettingsService` unit** (`apps/api/src/services/platformSettings/__tests__/`):
  precedence in all three states per key, `sources` correctness, base-URL trailing-slash
  normalization, cache hit inside the TTL, cache miss after `clearCache()`.
- **`platformSettingsInternalController`** — mirror
  `apps/api/src/__tests__/controllers/featureAccessInternalController.test.ts`: a fake service,
  a fake `req`/`res` with `audit.log` as a `vi.fn()`, and `testPrincipal()`. Assert the audit
  payload and status codes. Negative cases (`R10.5`, done-bar item 7): a non-operator principal
  is denied, and a malformed body returns `400` rather than writing rows.
- **Route-level** — a supertest case against the mounted internal router proving
  `requireOperator` is actually attached to all three verbs. A controller-only test passes even
  if the route is mounted unguarded.
- **Types** — `platformSettings.schema.test.ts` for bounds and `.strict()` rejection, plus the
  catalog-defaults assertion described in §2.
- **Regression** — existing Suno client and harvest tests still pass with the resolver injected
  and returning catalog defaults; assert that the resolved defaults equal today's env fallbacks
  (this is what catches the `pageDelayMs` class of mistake).
- **Web** — a render/save test for the page if it can be written against MSW in
  `apps/web/src/__tests__/admin/`; the feature-access precedent is helper-level tests only, so a
  manual test plan in the PR is acceptable if a full route test proves expensive (`R10.6`).

---

## 9. Future extensions (not in v1)

- Promote tier-2 keys from §2, one at a time — catalog entry only, no migration needed since the
  table is key/value.
- `GET /api/internal/platform-settings/raw` for a DB-rows-only diff view, if operators ask.
- Shorter TTL, or an explicit "refresh now" broadcast, if 60s proves too slow during an incident
  and there is more than one API task.
- Per-environment seed rows in a migration — generally avoid; use the UI after deploy.

---

## Implementation order

1. Types: catalog + DTOs + Zod schemas + tests
2. Entity + migration `1745645100075` + both `data-source.ts` registrations
3. `config/env.ts` `readSunoApi*Override()` helpers
4. `PlatformSettingsService` + unit tests
5. Internal controller + routes + audit actions + api-client
6. Wire `app.ts`, `CdrHarvestService` (four sites), EHR test connection
7. Admin UI + nav
8. Docs + `pnpm updocs`

Steps 1–6 are shippable without the UI, but finish the UI in the same PR — an operator-facing
tunable that can only be changed with `curl` has not delivered the goal, and done-bar item 4
wants the UI wired or an explicit API-only note.
