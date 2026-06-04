---
name: Platform settings DB
overview: Add a typed, audited `platform_setting` table and resolver with TTL cache, operator internal API, and admin UI—initially backing the four Suno tunables today read from env vars, with env retained as local/emergency override.
todos:
  - id: types-catalog
    content: Add platformSettingsCatalog + api/platformSettings.ts with Zod schemas, defaults, and tests in @quiver/types
    status: pending
  - id: db-migration
    content: Add PlatformSetting entity, migration 1745645100006, register in data-source.ts
    status: pending
  - id: resolver-service
    content: Implement PlatformSettingsService (env > DB > default, 60s cache, getSunoClientOptions)
    status: pending
  - id: internal-api
    content: Add platformSettingsInternalController, /api/internal/platform-settings routes, audit actions, api-client
    status: pending
  - id: wire-cdr
    content: Inject PlatformSettingsService via app.ts into CdrHarvestService and orgEhrConnectionController
    status: pending
  - id: admin-ui
    content: Add /admin/platform-settings page, nav link, react-query wired to internal API
    status: pending
  - id: docs
    content: Update CDR ops doc and identity-and-auth-architecture §10 with platform settings
    status: pending
isProject: false
---

# Database-backed platform settings

## Goal

Operators can change **global operational tunables** (starting with Suno harvest/client settings) **without Terraform apply or ECS task replacement**. Running API tasks pick up changes within a short TTL (no redeploy).

**In scope (v1):** generic platform-settings machinery + migration of the four Suno helpers in [`apps/api/src/config/env.ts`](apps/api/src/config/env.ts) (`SUNO_API_*`).

**Out of scope (v1):** per-org settings (use [`OrgEhrConnection`](apps/api/src/entities/OrgEhrConnection.ts)), feature flags (use [`FeatureDefault`](apps/api/src/entities/FeatureDefault.ts)), infra identity vars (Cognito, URLs, cookies—stay in ECS env / Terraform per [`docs/identity-and-auth-architecture.md`](docs/identity-and-auth-architecture.md) §10.1).

## Architecture

```mermaid
flowchart LR
  subgraph readPath [Read path at runtime]
    Consumer[CdrHarvestService / test connection]
    Resolver[PlatformSettingsService]
    Cache[TTL cache 60s]
    DB[(platform_setting)]
    Env[process.env override]
    Defaults["@quiver/types defaults"]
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

1. **`process.env`** if set (unchanged env var names for local dev and break-glass ops without DB writes).
2. **DB row** if present.
3. **Catalog default** from `@quiver/types` (same values as today’s `env.ts` fallbacks).

Document this in ops runbooks so engineers know env still wins when set.

### Cache behavior

Mirror [`SecretsLoader`](apps/api/src/services/secrets/SecretsLoader.ts): in-memory map, default **60s TTL**, `clearCache()` on successful PUT/DELETE. One `SELECT * FROM platform_setting` per refresh (small key set).

**Harvest note:** `CdrHarvestService` reads Suno options once per sync run at client construction—acceptable; mid-run changes apply on the next sync.

---

## 1. Schema and entity

**Table `platform_setting`**

| Column                      | Type             | Notes                                             |
| --------------------------- | ---------------- | ------------------------------------------------- |
| `setting_key`               | `varchar(64)` PK | Stable ids from catalog, e.g. `suno.apiBaseUrl`   |
| `value_json`                | `json` NOT NULL  | Typed per key at API boundary                     |
| `created_at` / `updated_at` | `datetime(3)`    | TypeORM `@CreateDateColumn` / `@UpdateDateColumn` |

**Entity:** [`apps/api/src/entities/PlatformSetting.ts`](apps/api/src/entities/PlatformSetting.ts) (new).

**Migration:** `1745645100006-PlatformSettings.ts` — create table only; **no seed rows** (empty DB = catalog defaults; avoids env-specific seed drift).

Register entity + migration in [`apps/api/src/db/data-source.ts`](apps/api/src/db/data-source.ts).

---

## 2. Typed catalog in `@quiver/types`

**New files:**

- [`packages/types/src/platformSettingsCatalog.ts`](packages/types/src/platformSettingsCatalog.ts) — keys, defaults, display labels, validation bounds.
- [`packages/types/src/api/platformSettings.ts`](packages/types/src/api/platformSettings.ts) — API payload types + Zod schemas.

**v1 keys** (map 1:1 to existing env vars):

| Key                        | Env override                      | Default                  | Validation                    |
| -------------------------- | --------------------------------- | ------------------------ | ----------------------------- |
| `suno.apiBaseUrl`          | `SUNO_API_BASE_URL`               | `https://prod.suno.tech` | HTTPS URL, strip trailing `/` |
| `suno.pageDelayMs`         | `SUNO_API_PAGE_DELAY_MS`          | `300`                    | int ≥ 0                       |
| `suno.maxRetries`          | `SUNO_API_MAX_RETRIES`            | `5`                      | int > 0                       |
| `suno.rateLimitMaxRetries` | `SUNO_API_RATE_LIMIT_MAX_RETRIES` | `12`                     | int > 0                       |

Export from [`packages/types/src/index.ts`](packages/types/src/index.ts).

**API shape (nested, operator-friendly):**

```ts
type PlatformSettingsPayload = {
  suno: {
    apiBaseUrl: string;
    pageDelayMs: number;
    maxRetries: number;
    rateLimitMaxRetries: number;
  };
  // future groups: harvest, auth, ...
};

type PlatformSettingsMetaPayload = PlatformSettingsPayload & {
  sources: Record<PlatformSettingKey, "env" | "database" | "default">;
};
```

`GET` returns **effective** values + `sources` so the UI can badge overrides.

`PUT` accepts full `PlatformSettingsPayload` (replace all catalog keys in DB—simple, matches feature-access “save matrix” mental model). Alternative if preferred during impl: partial PATCH; full replace is fewer edge cases for v1.

`DELETE` clears all rows (revert to defaults/env).

Add schema tests in [`packages/types/src/__tests__/`](packages/types/src/__tests__/) (mirror [`orgs.schema.test.ts`](packages/types/src/__tests__/orgs.schema.test.ts)).

---

## 3. `PlatformSettingsService`

**New:** [`apps/api/src/services/platformSettings/PlatformSettingsService.ts`](apps/api/src/services/platformSettings/PlatformSettingsService.ts)

Responsibilities:

- `getEffective(): PlatformSettingsMetaPayload` — merge env / DB / defaults; compute `sources`.
- `getSunoClientOptions(): Pick<SunoClientOpts, 'baseUrl' | 'pageDelayMs' | ...>` — thin helper for CDR code.
- `replaceAll(payload): Promise<{ changes: ... }>` — transaction: delete all rows, insert validated rows; `clearCache()`.
- `clearAll(): Promise<void>` — delete all rows; audit via controller.

Keep env parsing in [`apps/api/src/config/env.ts`](apps/api/src/config/env.ts) as **private helpers** used only by the resolver (or move parse logic into the service and deprecate public `getSunoApi*` exports).

---

## 4. Internal operator API

**Controller:** [`apps/api/src/controllers/platformSettingsInternalController.ts`](apps/api/src/controllers/platformSettingsInternalController.ts)

Pattern from [`featureAccessInternalController.ts`](apps/api/src/controllers/featureAccessInternalController.ts):

- `GET /api/internal/platform-settings` → meta payload
- `PUT /api/internal/platform-settings` → validate body, replace rows, `204`, audit
- `DELETE /api/internal/platform-settings` → clear rows, `204`, audit

**Audit actions** (new string constants, e.g. in [`apps/api/src/audit/`](apps/api/src/audit/) or inline like feature access):

- `PLATFORM_SETTINGS_UPDATED` — details: `{ mode: 'replace', changes: { key: { before, after } } }`
- `PLATFORM_SETTINGS_CLEARED`

**Routes:** extend [`createInternalAuthDomainsRouter`](apps/api/src/routes/authDomains.ts) or extract `createInternalRouter(deps)` that mounts both auth-domain reconcile and platform-settings (cleaner as file grows).

**Auth:** `requireOperator()` on all routes (same as feature-access defaults).

**Api client:** [`packages/api-client/src/internalPlatformSettings.ts`](packages/api-client/src/internalPlatformSettings.ts) + wire on [`ApiClient`](packages/api-client/src/client.ts) as `internalPlatformSettings`.

---

## 5. Wire consumers (stop reading Suno env directly)

| File                                                                                      | Change                                                                                                                                        |
| ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| [`CdrHarvestService.ts`](apps/api/src/services/cdr/CdrHarvestService.ts)                  | Add `platformSettings: PlatformSettingsService` to `CdrHarvestServiceDeps`; build `SunoClient` from `platformSettings.getSunoClientOptions()` |
| [`orgEhrConnectionController.ts`](apps/api/src/controllers/orgEhrConnectionController.ts) | Pass `platformSettings` in deps; test-connection uses same resolver                                                                           |
| [`app.ts`](apps/api/src/app.ts)                                                           | `const platformSettings = new PlatformSettingsService(dataSource)` once; pass into internal router + `createOrgsRouter` deps                  |
| [`orgs.ts`](apps/api/src/routes/orgs.ts)                                                  | Extend `MountAuthDomainRoutesDeps` (or rename to `MountOrgsRouteDeps`) with optional `platformSettings`                                       |

**Tests:** inject a fake/stub `PlatformSettingsService` in existing controller tests; add unit tests for resolver precedence (env > db > default) and controller validation/audit.

---

## 6. Admin UI

**Route:** `/admin/platform-settings` — register in [`apps/web/src/App.tsx`](apps/web/src/App.tsx) and [`ShellSelector.tsx`](apps/web/src/shells/ShellSelector.tsx) under Platform admin nav (near Feature access).

**Page:** [`apps/web/src/routes/admin/platform-settings/index.tsx`](apps/web/src/routes/admin/platform-settings/index.tsx)

- `useQuery` → `client.internalPlatformSettings.get()`
- Form: 4 fields with labels/help from catalog metadata
- Show small badge per field when `sources[key] === 'env'` (“Overridden by environment”)
- Save → `PUT`; “Reset to defaults” → `DELETE` with confirm dialog
- `toast` + query invalidation (same as [`DefaultsEditor.tsx`](apps/web/src/routes/admin/feature-access/DefaultsEditor.tsx))

Optional: link from EHR connection panel help text (“Suno rate limits: Platform settings”).

---

## 7. Documentation

Update:

- [`docs/cdr-ingest-and-clinical-review-operations.md`](docs/cdr-ingest-and-clinical-review-operations.md) — Suno tuning via **Platform admin → Platform settings**; note env override for emergencies.
- [`docs/identity-and-auth-architecture.md`](docs/identity-and-auth-architecture.md) §10 — new subsection **10.x Platform settings** (table, API paths, precedence, audit).
- Short **operator** note: changes visible within ~60s; new sync runs use new values.

---

## 8. Testing checklist

- `PlatformSettingsService` unit: precedence, URL normalization, invalid JSON rejected at PUT
- `platformSettingsInternalController` integration: operator-only, 400 on bad body, audit called
- Regression: existing Suno client / harvest tests pass with injected defaults
- Web: minimal render/save test if project pattern exists for admin routes; otherwise manual test plan in PR

---

## 9. Future extensions (not in v1 PR)

- Additional keys (global harvest concurrency, maintenance mode) — add to catalog + migration only if new semantics need DB constraints
- Per-env seed in migration (usually avoid; use UI once deployed)
- `GET /api/internal/platform-settings/raw` for DB-only rows (only if operators need diff view)
- Shorter TTL or pub/sub invalidation if 60s is too slow for incidents

---

## Implementation order

1. Types catalog + Zod schemas + tests
2. Migration + entity + data-source registration
3. `PlatformSettingsService` + unit tests
4. Internal controller + routes + api-client
5. Wire `app.ts`, CDR harvest + EHR test connection
6. Admin UI
7. Docs

This keeps API + resolver shippable before UI, but complete the UI in the same PR if you want operators unblocked without curl.
