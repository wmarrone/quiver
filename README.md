# Quiver

by Arrow Audiology

TypeScript monorepo — Express API, React web app, and shared component library.

## Codebase valuation

Estimated replacement cost and refresh process: [CODEBASE_VALUATION.md](CODEBASE_VALUATION.md) · [CODEBASE_VALUATION_MAINTENANCE.md](CODEBASE_VALUATION_MAINTENANCE.md)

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
pnpm --filter @quiver/ztheme dev   # Style guide on http://localhost:5174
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
  ztheme/       Style guide / kitchen sink (@quiver/ztheme)  → http://localhost:5174
packages/
  core-ui/      shadcn/ui component library  (@quiver/core-ui)
  types/        Shared TypeScript types       (@quiver/types)
  api-client/   Typed REST client            (@quiver/api-client)
  tsconfig/     Shared tsconfig bases        (@quiver/tsconfig)
  eslint-config/ Shared ESLint configs       (@quiver/eslint-config)
```

## Common commands

| Command             | Description                               |
| ------------------- | ----------------------------------------- |
| `pnpm dev`          | Start all apps in dev mode                |
| `pnpm build`        | Build all packages and apps               |
| `pnpm typecheck`    | Type-check everything                     |
| `pnpm lint`         | Lint everything                           |
| `pnpm test`         | Run all tests                             |
| `pnpm clean`        | Remove all build outputs and node_modules |
| `pnpm format`       | Run Prettier on the repo (write)          |
| `pnpm format:check` | Check formatting (e.g. in CI)             |

## Engineering standards and audits

- [AGENTS.md](AGENTS.md) — the entry point for Cursor agents, cloud agents, and the humans who launch them. Its pointer table names the live contract for each area.
- [docs/dev/](docs/dev/README.md) — index of engineering docs.
- [docs/dev/engineering-standards.md](docs/dev/engineering-standards.md) — the code-quality contract `AGENTS.md` points at: numbered rules a reviewer can cite by number.
- [docs/dev/craftsmanship-audit.md](docs/dev/craftsmanship-audit.md) — open structural findings (SOLID, DRY, interface design, Twelve-Factor).
- [docs/dev/audit.md](docs/dev/audit.md) — security audit · [docs/dev/audit-ui.md](docs/dev/audit-ui.md) — UI and accessibility · [docs/dev/access-control-audit.md](docs/dev/access-control-audit.md) — authorization mechanics.

## Code style

**Prettier** (single-quoted strings, no semicolons) formats the repo; **ESLint** lints with shared rules from `packages/eslint-config`. The [`.vscode/extensions.json`](.vscode/extensions.json) in this repo recommends the Prettier, ESLint, and Tailwind CSS IntelliSense extensions for Cursor/VS Code.

Conventions beyond formatting — layering, validation, config, and infrastructure rules — are in [docs/dev/engineering-standards.md](docs/dev/engineering-standards.md).

## Git blame and the bulk format commit

The first mass Prettier run is recorded in [`.git-blame-ignore-revs`](.git-blame-ignore-revs) so it can be skipped when tracing history. Enable it locally (once per clone):

```bash
git config blame.ignoreRevsFile .git-blame-ignore-revs
```

## Adding shadcn components

Components are added to `packages/core-ui` and shared across apps:

```bash
cd packages/core-ui
pnpm dlx shadcn@latest add <component>
```

Then re-export from `packages/core-ui/src/index.ts` and import in any app:

```ts
import { Button, Dialog } from '@quiver/core-ui'
```

## Style guide (ztheme)

`apps/ztheme` is a live style guide and kitchen sink at **http://localhost:5174**.

```bash
pnpm --filter @quiver/ztheme dev
```

It showcases every UI primitive from `@quiver/core-ui` and renders the primary `AppShell` layout (sidebar-07 collapsible sidebar + sidebar-16 sticky header + dashboard-01 content). Routes:

| Route         | Description                                                 |
| ------------- | ----------------------------------------------------------- |
| `/`           | Dashboard (SectionCards + ChartAreaInteractive + DataTable) |
| `/components` | Kitchen sink — all components with variants                 |
| `/colors`     | Live token viewer (oklch / hex / hsl, light + dark)         |
| `/charts`     | Area chart gallery                                          |
| `/login`      | Login page (login-02 two-column layout)                     |

**The `AppShell` component** (`@quiver/core-ui/layouts`) is the intended primary app layout for `apps/web` going forward.

## Database (local development)

The API uses **TypeORM** against a **MySQL-compatible** database. For local dev, point it at your local MySQL instance via `apps/api/.env`.

Migrations live in [`apps/api/src/migrations/`](apps/api/src/migrations/). `synchronize` is always `false`; use migrations only.

## Clinical data (CDR)

- [docs/clinical-data-repository-architecture.md](docs/clinical-data-repository-architecture.md) — engineer / architect reference for CDR tables, provenance, deduplication, and audit vocabulary.
- [docs/clinical-data-repository-operations.md](docs/clinical-data-repository-operations.md) — business / ops guide for what the CDR stores and how imports relate to runs and captures.
- [docs/clinical-data-repository-architecture.md](docs/clinical-data-repository-architecture.md) — CDR schema and ingest pipeline (all phase-2 fact tables live)
- [docs/suno-cdr-patient-sync.md](docs/suno-cdr-patient-sync.md) — Suno ingest surfaces, record kinds, hash recipes, and appointment windowing.
- [docs/cdr-ingest-and-clinical-review-operations.md](docs/cdr-ingest-and-clinical-review-operations.md) — operator runbook for Suno bearer tokens, on-demand sync, and Clinical Data Review.

## Identity & authentication

- Cursor / cloud agents start at [AGENTS.md](AGENTS.md).
- [docs/identity-and-auth-architecture.md](docs/identity-and-auth-architecture.md) — engineer / architect reference for the principals, auth-domain, and audit subsystems.
- [docs/identity-and-auth-operations.md](docs/identity-and-auth-operations.md) — admin / ops guide covering customer onboarding, day-2 operations, and configuration.
- [docs/features-roles-and-shells.md](docs/features-roles-and-shells.md) — features, practice personas, shells, and operator impersonation.
- [docs/org-multi-capacity-and-lifecycle.md](docs/org-multi-capacity-and-lifecycle.md) — design: multi-hat memberships, overlay collections (edges-first), partners/investors, clinical vs business feature families, CRM/IWMS, admin UX.
