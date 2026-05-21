# @quiver/api

Express API with TypeORM + MySQL (Aurora MySQL–compatible).

## Database migrations

```bash
pnpm build
pnpm migration:run
```

Requires `DB_*` env vars (see `.env.example`).

**ECS / container:** after `pnpm build`, run compiled migrations with `pnpm migrate:run:dist` (same as `node dist/db/migrate.js`). The Docker image includes `dist/db/migrate.js` for one-off Fargate tasks.

## Tests

- **Unit / default:** `pnpm test` — no database required (integration block is skipped).
- **Entity + constraint tests:** start test MySQL, then:

  ```bash
  docker compose -f docker-compose.test.yml up -d
  cp .env.test.example .env.test   # adjust if needed
  set -a && source .env.test && set +a   # or export vars manually
  QUIVER_INTEGRATION_DB=1 pnpm test
  ```

## Identity & CDR schema

Core identity tables: `org`, `org_relationship`, `auth_domain`, `user`, `location`, `audit_log` — see [docs/identity-and-auth-architecture.md](../../docs/identity-and-auth-architecture.md) §2 and `src/migrations/1745644800000-InitialSchema.ts`.

Clinical Data Repository (phase 1): `cdr_ingestion_run`, `cdr_source_capture`, `cdr_patient`, `cdr_patient_policy` — see [docs/clinical-data-repository-architecture.md](../../docs/clinical-data-repository-architecture.md), [docs/cdr-deferred-clinical-entities.md](../../docs/cdr-deferred-clinical-entities.md), and `src/migrations/1745645100001-CdrInitialSchema.ts`.
