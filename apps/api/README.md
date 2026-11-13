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
- **Assistant MCP token (local only):** `pnpm --filter @quiver/api dev:assistant-token -- --user <email-or-id>` refreshes the Cognito token on that user's assistant grant. It runs only when `NODE_ENV` is `development` or `test`. Usage and the `tools/list` curl are in `scripts/devAssistantToken.ts`.
- **Entity + constraint / integration tests:** start test MySQL, then:

  ```bash
  docker compose -f docker-compose.test.yml up -d
  cp .env.test.example .env.test   # adjust if needed
  set -a && source .env.test && set +a   # or export vars manually
  QUIVER_INTEGRATION_DB=1 pnpm test
  ```

  > **Guardrail:** integration suites create/mutate real rows. A setup guard
  > (`src/__tests__/support/integrationDbGuard.ts`) refuses to run when
  > `QUIVER_INTEGRATION_DB=1` unless `DB_NAME` looks like a dedicated test
  > database (name contains `test`/`integration`, e.g. `quiver_test` here or
  > `quiver_integration` in CI). This prevents accidentally polluting
  > `quiver_dev` when `.env.test` isn't sourced. Teardown is just tearing down
  > the disposable DB: `docker compose -f docker-compose.test.yml down -v`.
  > In CI, a missing `QUIVER_INTEGRATION_DB=1` fails the integration run.

- **Cleaning up test-org pollution:** if integration tests ever ran against a
  non-test DB and left behind orgs (`OP …`, `Loc …`, `Test`, `X`, …), remove
  them with the cleanup script. It is dry-run by default:

  ```bash
  pnpm --filter @quiver/api cleanup:test-orgs            # list candidates only
  pnpm --filter @quiver/api cleanup:test-orgs --confirm  # delete them + dependents
  ```

## Identity & CDR schema

Core identity tables: `org`, `org_relationship`, `auth_domain`, `user`, `location`, `audit_log` — see [docs/identity-and-auth-architecture.md](../../docs/identity-and-auth-architecture.md) §2 and `src/migrations/1745644800000-InitialSchema.ts`.

Clinical Data Repository (phase 1): `cdr_ingestion_run`, `cdr_source_capture`, `cdr_patient`, `cdr_patient_policy` — see [docs/clinical-data-repository-architecture.md](../../docs/clinical-data-repository-architecture.md) and `src/migrations/1745645100001-CdrInitialSchema.ts`.
