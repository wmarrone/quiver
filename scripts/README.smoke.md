# Smoke runner (`scripts/smoke.ts`)

Runs quick HTTP checks against a deployed API (or any reachable base URL).

## Usage

```bash
export SMOKE_BASE_URL=https://api-nonprod.example.com
export QUIVER_SMOKE_SESSION_COOKIE='quiver.sid=s%3A....'   # platform admin session
# Optional: exercise GET /api/auth-domains/:slug
export SMOKE_AUTH_DOMAIN_SLUG=your_auth_domain_slug
# Optional: exercise GET /api/orgs/:slug/relationships
export SMOKE_ORG_SLUG=your_org_slug

pnpm test:smoke
# or
pnpm exec tsx scripts/smoke.ts --base-url=https://api-nonprod.example.com
```

Exit code `0` when all executed checks pass; non-zero on the first failure with a `[smoke] FAIL:` line on stderr.

## CI / post-deploy

Use a **5-minute hard timeout** on the job step. Provide `QUIVER_SMOKE_SESSION_COOKIE` from your deployment’s secret store or OIDC-federated automation (no long-lived IAM user keys).

When `QUIVER_SMOKE_SESSION_COOKIE` is unset, the script still validates `/healthz` and anonymous `/auth/session` → 401, then exits successfully while logging that admin checks were skipped.

With a session cookie, the script also calls `GET /api/auth-domains` (list) in addition to `GET /api/orgs`.
