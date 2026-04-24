# Quiver 
by Arrow Audiology

TypeScript monorepo — Express API, React web app, and shared component library.

## Requirements

- **Node 24** — use `nvm use` (`.nvmrc` is pinned to 24)
- **pnpm 10+** — `npm install -g pnpm` or see [pnpm.io](https://pnpm.io/installation)

## Setup

```bash
# 1. Install all workspace dependencies
pnpm install

# 2. Configure the API environment
cp apps/api/.env.example apps/api/.env
# Edit apps/api/.env with your local MySQL credentials
```

## Development

Run everything in parallel:

```bash
pnpm dev
```

Or run individual apps:

```bash
pnpm --filter @quiver/api dev      # API on http://localhost:3000
pnpm --filter @quiver/web dev      # Web app on http://localhost:5173
```

### Verify the API

```bash
curl http://localhost:3000/health
# { "status": "ok", "db": "up" }   — when DB is reachable
# { "status": "ok", "db": "down" } — server is up but DB is not connected
```

The server boots without a database connection. Set `DB_*` variables in `apps/api/.env` to connect.

## Monorepo structure

```text
apps/
  api/          Express + TypeORM API  (@quiver/api)
  web/          Vite + React web app   (@quiver/web)
packages/
  core-ui/      shadcn/ui component library  (@quiver/core-ui)
  types/        Shared TypeScript types       (@quiver/types)
  api-client/   Typed REST client            (@quiver/api-client)
  tsconfig/     Shared tsconfig bases        (@quiver/tsconfig)
  eslint-config/ Shared ESLint configs       (@quiver/eslint-config)
```

## Common commands

| Command | Description |
|---|---|
| `pnpm dev` | Start all apps in dev mode |
| `pnpm build` | Build all packages and apps |
| `pnpm typecheck` | Type-check everything |
| `pnpm lint` | Lint everything |
| `pnpm test` | Run all tests |
| `pnpm clean` | Remove all build outputs and node_modules |

## Adding shadcn components

Components are added to `packages/core-ui` and shared across apps:

```bash
cd packages/core-ui
pnpm dlx shadcn@latest add <component>
```

Then re-export from `packages/core-ui/src/index.ts` and import in any app:

```ts
import { Button, Dialog } from "@quiver/core-ui";
```

## Database (local development)

The API uses **TypeORM** against a **MySQL-compatible** database. For local dev, point it at your local MySQL instance via `apps/api/.env`.

Migrations live in `apps/api/src/db/migrations/` (populated by plan 01 — principals & auth). `synchronize` is always `false`; use migrations only.

## Next steps

- **Plan 01** — Principals, auth domains, Cognito SSO, admin API & UI
- **Plan 00** — AWS/GitHub CI/CD infrastructure (Terraform, ECS, Aurora)
