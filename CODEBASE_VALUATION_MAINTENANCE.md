# Maintaining CODEBASE_VALUATION.md

This document is the **process** for refreshing [CODEBASE_VALUATION.md](./CODEBASE_VALUATION.md). Edit this file rarely — only when methodology or rate assumptions change. Put new numbers and changelog entries in the valuation doc.

---

## When to refresh

- **Quarterly** standing review
- **After major milestones**, for example:
  - New EHR adapter (CounselEAR, Blueprint, etc.)
  - New compliance scope (SOC 2, additional HIPAA controls)
  - ~20%+ growth in production SLOC
  - Production launch of a previously stubbed module (portfolio dashboard, Bullseye aggregation, etc.)
- **Before** M&A diligence, fundraising tech review, or IP insurance renewal

---

## Refresh workflow

1. Check out the branch to measure (usually `master`).
2. Record **as-of date** and **git SHA**: `git rev-parse --short HEAD`
3. Run `pnpm measure --coverage --integration --audit`. The script prints the size tables, coverage, discipline-over-time counts, the hardening scorecard inputs, and the subsystem matrix, and writes the same data to `coverage/measure/report.md` and `coverage/measure/summary.json` (gitignored).
   - `--coverage` runs v8 coverage for the API, web, apex, types, core-ui, and api-client unit suites.
   - `--integration` also runs the MySQL integration suite and merges it into the API totals. The script loads `apps/api/.env.test` for that child process only, and it refuses to start unless `DB_NAME` contains `test` or `integration`. The database comes from `apps/api/docker-compose.test.yml`.
   - `--audit` runs `pnpm audit --json` and needs network access. It is a point-in-time reading. CI does not run it.
   - If a flag is omitted, the script prints `n/m` for the columns it did not measure. Do not fill those from memory.
4. Update the **Measured size** and **Breakdown by area** tables in `CODEBASE_VALUATION.md` from the script output.
5. Review the **subsystem WBS** — adjust person-months for new, removed, or materially changed subsystems (see [WBS rules](#wbs-update-rules)). When a WBS row is added or removed, update the matching entry in [`scripts/measure/subsystems.ts`](scripts/measure/subsystems.ts) in the same change.
6. Score hardening dimensions 6 and 7 (the only judgment scores). The script scores the other six. Compute H and the [hardening adjustment](#hardening-adjustment).
7. Recompute **cost ranges** from person-months × [rate assumptions](#rate-assumptions), then apply the hardening adjustment to the mid tier only.
8. Update **complexity factors** and **moat decomposition** if material changes occurred.
9. Append a row to the **Changelog** table in `CODEBASE_VALUATION.md`, including H, API branch coverage, and the test-accompanied commit ratio.
10. Commit both files together with message like: `docs: refresh codebase valuation (YYYY-MM-DD)`.

The weekly valuation job is not a refresh of this document. It never edits these pages. Hand-set numbers (integrity, security, and the rebuild estimate) move only when a person edits `scripts/valuation-overrides.json` in the same change as this document. Dimension 4 no longer needs a hand score; the script reads the sharded CI commands.

---

## Measurement commands

`pnpm measure` is the source of truth for a refresh. The commands below are the fallback when the script cannot run. They exclude `node_modules/`, `dist/`, `.turbo/`, `.next/`, `_sandbox/`, and `_localdata/`. The script uses the same exclusions, and it also skips `coverage/`, `.git/`, and `.terraform/`.

### Git metadata

```bash
git rev-parse --short HEAD
git log -1 --format='%ai'
```

### Total and test SLOC

```bash
# Total TypeScript / TSX
wc -l $(find . \( -name "*.ts" -o -name "*.tsx" \) \
  ! -path "*/node_modules/*" ! -path "*/dist/*" \
  ! -path "*/.turbo/*" ! -path "*/.next/*" \
  ! -path "*/_sandbox/*" ! -path "*/_localdata/*") | tail -1

# Test SLOC
wc -l $(find . \( -name "*.test.ts" -o -name "*.test.tsx" \) \
  ! -path "*/node_modules/*" ! -path "*/dist/*" \
  ! -path "*/.turbo/*" ! -path "*/_sandbox/*" ! -path "*/_localdata/*") | tail -1
```

Production SLOC ≈ total − test SLOC. Test ratio ≈ test / total.

### File and module counts

```bash
# Source files
find . \( -name "*.ts" -o -name "*.tsx" \) \
  ! -path "*/node_modules/*" ! -path "*/dist/*" ! -path "*/.turbo/*" \
  ! -path "*/.next/*" ! -path "*/_sandbox/*" ! -path "*/_localdata/*" | wc -l

# Test files
find . \( -name "*.test.ts" -o -name "*.test.tsx" \) \
  ! -path "*/node_modules/*" ! -path "*/dist/*" \
  ! -path "*/.turbo/*" ! -path "*/_sandbox/*" ! -path "*/_localdata/*" | wc -l

# DB entities and migrations
ls apps/api/src/entities/*.ts | wc -l
ls apps/api/src/migrations/*.ts | wc -l

# API surface. These counts include tests. The valuation's "route modules" and
# "React components" rows exclude them (39 modules, 196 components on 2026-10-16).
find apps/api/src/routes -name "*.ts" | wc -l
find apps/api/src/services -name "*.ts" ! -name "*.test.ts" | wc -l
find apps/web/src/components -name "*.tsx" | wc -l
```

### Per-area breakdown

```bash
for area in apps/api apps/web/src packages/types/src packages/core-ui/src \
            packages/api-client/src apps/care apps/apex; do
  files=$(find "$area" \( -name "*.ts" -o -name "*.tsx" \) \
    ! -path "*/node_modules/*" ! -path "*/dist/*" | wc -l | tr -d ' ')
  lines=$(find "$area" \( -name "*.ts" -o -name "*.tsx" \) \
    ! -path "*/node_modules/*" ! -path "*/dist/*" \
    | while read f; do wc -l < "$f"; done | awk '{s+=$1} END {print s+0}')
  echo "$area | $files | $lines"
done

# Cognito OTP Lambda + email branding
wc -l $(find packages/cognito-email-otp-lambda packages/email-branding \
  \( -name "*.ts" -o -name "*.tsx" \) ! -path "*/node_modules/*" ! -path "*/dist/*") | tail -1
```

### Domain-specific subsystems

```bash
# Terraform (exclude .terraform cache)
wc -l $(find infra -name "*.tf" ! -path "*/.terraform/*") | tail -1

# CDR adapters (production only)
wc -l $(find apps/api/src/cdr -name "*.ts" ! -name "*.test.ts") | tail -1

# CDR services (includes feed / split / Sage)
wc -l $(find apps/api/src/services/cdr -name "*.ts" ! -name "*.test.ts" ! -path "*/__tests__/*") | tail -1
wc -l $(find apps/api/src/services/cdr/sunoFeed -name "*.ts" ! -name "*.test.ts") | tail -1
wc -l $(find apps/api/src/services/cdr/sunoSplit -name "*.ts" ! -name "*.test.ts") | tail -1
wc -l $(find apps/api/src/services/cdr/sagePublish -name "*.ts" ! -name "*.test.ts") | tail -1

# VCP analytics
wc -l $(find apps/api/src/services/vcp -name "*.ts" ! -name "*.test.ts") | tail -1

# Bullseye
wc -l $(find apps/api/src/services/bullseye -name "*.ts" ! -name "*.test.ts") | tail -1

# Arrow Speech Index
wc -l $(find apps/api/src/services/arrowSpeechIndex -name "*.ts" ! -name "*.test.ts" ! -path "*/__tests__/*") | tail -1

# IWMS operational + locations
wc -l $(find apps/api/src/services/operational -name "*.ts" ! -name "*.test.ts" ! -path "*/__tests__/*") | tail -1
wc -l $(find apps/api/src/services/locations -name "*.ts" ! -name "*.test.ts" ! -path "*/__tests__/*") | tail -1
```

---

## WBS update rules

Use these when adjusting the subsystem table in `CODEBASE_VALUATION.md`. Ranges are person-months of focused engineering. Test and hardening effort is applied once, as the [hardening adjustment](#hardening-adjustment) on the mid-range dollars, rather than as a flat percent on every row.

| Change                                                      | Adjust PM by               |
| ----------------------------------------------------------- | -------------------------- |
| New EHR adapter (full harvest + projections + hash recipes) | +8–15                      |
| Major extension to existing adapter (new record kinds)      | +2–5                       |
| New KPI / metric engine module                              | +2–4                       |
| Stub → shipped dashboard (single persona surface)           | +2–4                       |
| Stub → shipped portfolio / multi-org rollup UI              | +4–6                       |
| New HIPAA control or infra module                           | +1–3                       |
| Commodity CRUD UI (admin settings, list/detail)             | +0.5–1                     |
| Removed or deprecated subsystem                             | Subtract prior PM estimate |

After adjusting individual rows, re-sum the WBS total and update cost ranges.

**Do not** scale person-months linearly with total LOC — domain integration and compliance work dominates.

---

## Rate assumptions

Edit here when market rates change. The valuation doc references these implicitly via its cost-range table.

| Scenario                      | $ / person-month | Basis                  |
| ----------------------------- | ---------------- | ---------------------- |
| In-house senior eng           | ~$15K            | ~$180K/yr fully loaded |
| Blended product team          | ~$22K            | Eng + PM + QA + DevOps |
| US consultancy / dev shop     | ~$30–40K         | Agency billing rates   |
| Healthcare-specialist premium | ~$35–50K         | +30–50% on consultancy |

**Per-LOC sanity checks** (use total SLOC from measurement):

| Tier                         | $ / LOC | When to use                                     |
| ---------------------------- | ------- | ----------------------------------------------- |
| Generic enterprise           | $15     | Lower bound; non-regulated CRUD-heavy codebases |
| Regulated vertical           | $25     | HIPAA, audit, encryption requirements           |
| Integration-heavy healthcare | $40     | Upper bound; multiple vendor adapters           |

COCOMO-style formulas (e.g. Effort ≈ 3.0 × KLOC^1.12) treat all code as net-new and typically **overstate** effort for monorepos with frameworks and shared packages. Use WBS as the primary method; LOC formulas as sanity checks only.

---

## Complexity factor checklist

Review each refresh; note changes in the valuation doc's complexity table.

- [ ] HIPAA / HITRUST scope expanded or contracted?
- [ ] New vendor integration or adapter shipped?
- [ ] Test-to-code ratio materially changed (>5 pp)?
- [ ] Hardening score moved by 10 or more points?
- [ ] New Critical or High finding open?
- [ ] Previously stubbed features now in production?
- [ ] Bus factor improved (additional committers with domain knowledge)?
- [ ] Architecture docs added or stale?

---

## Hardening scorecard rubric

Eight dimensions, each scored 0 to 3. Composite **H = sum / 24 × 100**.

Dimensions 1–5 and 8 are scored by [`scripts/measure/score.ts`](scripts/measure/score.ts) from the thresholds in this section. Dimensions 6 and 7 are judgment. Each judgment score needs one line of evidence that names a file, a count, or an ADR. H is not computed while either judgment score is blank.

The score moves the mid-range dollars, so the auto-scored dimensions exist to keep that movement tied to a measurement.

### 1. Test depth and coverage (auto)

Branch coverage is weighted **70%** on `apps/api/src/services/` and `apps/api/src/cdr/`, and **30%** on everything else measured. Files with no branches are left out of the branch total.

The test-accompanied commit ratio is the share of non-merge commits that change production `src/` TypeScript and also change a test. Use the trailing 90 days when that window has at least 10 such commits. Otherwise use all history.

Coverage alone tops out at 2. A 3 also requires the commit ratio, because [R10](docs/dev/engineering-standards.md) treats coverage as a weak proxy by itself.

| Score | Rule                                                                    |
| ----- | ----------------------------------------------------------------------- |
| n/m   | Coverage was not run                                                    |
| 0     | Weighted branch coverage below 25%                                      |
| 1     | Weighted branch coverage at least 25% and below 50%                     |
| 2     | Weighted branch coverage at least 50%                                   |
| 3     | Score would be 2, and the test-accompanied commit ratio is at least 70% |

### 2. Negative-path and authorization testing (auto)

A guarded route module is a file under `apps/api/src/routes/` that calls `requireFeature`, `requireAnyFeature`, `requireOperator`, or `requirePhiAccess`. It counts as covered when some test file both names that module and asserts HTTP 403. Naming means the test refers to the route file (`routes/cdr.ts`, `cdr.ts`) or to the controller the route calls (`arrowSpeechIndexController`). A directory that only shares the basename (`src/cdr/`, `services/rpt/`) is not a reference. The gap ratio is uncovered guarded modules divided by guarded modules.

| Score | Rule                                                                |
| ----- | ------------------------------------------------------------------- |
| 0     | No guarded route module was detected, or the gap ratio is above 60% |
| 1     | Gap ratio above 25% and at most 60%                                 |
| 2     | Gap ratio above 0 and at most 25%                                   |
| 3     | Every guarded route module has a 403 denial test                    |

### 3. Integration realism (auto)

MySQL suites are `*.test.ts` files under `tests/integration/`. Browser end-to-end coverage is a Playwright or Cypress config. The smoke signal is `scripts/smoke.ts`.

| Score | Rule                                                                         |
| ----- | ---------------------------------------------------------------------------- |
| 0     | No MySQL suites and no smoke script                                          |
| 1     | A smoke script, or at least one MySQL suite, without the pair required for 2 |
| 2     | At least 5 MySQL suites and a smoke script                                   |
| 3     | Score would be 2, and a browser end-to-end config exists                     |

### 4. CI enforcement (auto)

Read from `.github/workflows/`. A file-scoped coverage gate is a Vitest threshold on a named file list. A repo-wide gate is a threshold on `src/**`.

| Score | Rule                                                                                                                                       |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 0     | The PR workflow is missing lint, typecheck, or unit tests                                                                                  |
| 1     | The PR workflow runs lint, typecheck, and unit tests                                                                                       |
| 2     | The PR workflow also runs integration tests, migration lint, and `terraform validate`                                                      |
| 3     | Score would be 2, the deploy workflow re-runs integration tests, CI runs a dependency or security scan, and the coverage gate is repo-wide |

### 5. Static and contract guarantees (auto)

Strict mode is read from `packages/tsconfig/base.json`. Zod schema files are `packages/types/src/schemas/**/*.ts`. Charter tiers are the `_Tier:_` labels in `docs/dev/engineering-standards.md`.

| Score | Rule                                                             |
| ----- | ---------------------------------------------------------------- |
| 0     | `strict` is off                                                  |
| 1     | `strict` is on                                                   |
| 2     | Also at least 10 Zod schema files, and migration lint runs in CI |
| 3     | Also at least half of the charter rules are tagged Automated     |

### 6. Data integrity and ingest resilience (judgment)

| Score | Rule                                                                                            |
| ----- | ----------------------------------------------------------------------------------------------- |
| 0     | An ingest path can drop a record without a retained failure                                     |
| 1     | Retries exist, and failed rows are not parked or quarantined                                    |
| 2     | The primary ingest channels take a lease, park or quarantine a bad record, and cap retries      |
| 3     | All of score 2, and each ingest channel has a test that a failed record is retained and visible |

### 7. Security and PHI controls (judgment)

| Score | Rule                                                                                         |
| ----- | -------------------------------------------------------------------------------------------- |
| 0     | PHI routes are missing authorization or audit                                                |
| 1     | Authorization and some audit exist, and a Critical or High finding is open                   |
| 2     | PHI controllers audit, auth routes are rate limited, and no Critical or High finding is open |
| 3     | All of score 2, Content-Security-Policy is enforced, and no Medium finding is open           |

### 8. Operational resilience (auto)

Counts come from Terraform source: `aws_cloudwatch_metric_alarm` resources, `backup_retention_period` and `deletion_protection` in `infra/envs/prod`, `aws_s3_bucket_versioning` resources, `aws_wafv2_*` resources, and any `guardduty` reference under `infra/envs/`.

| Score | Rule                                                                                                                             |
| ----- | -------------------------------------------------------------------------------------------------------------------------------- |
| n/m   | Prod `backup_retention_period` was not found. A missing figure is not zero days.                                                 |
| 0     | Fewer than 5 alarms, prod backup retention under 7 days, or no versioned bucket                                                  |
| 1     | At least 5 alarms, prod backup retention of at least 7 days, and at least one versioned bucket                                   |
| 2     | At least 15 alarms, prod backup retention of at least 35 days, prod Aurora deletion protection, and at least 3 versioned buckets |
| 3     | All of score 2, plus a WAF resource or GuardDuty referenced from an environment composition                                      |

---

## Hardening adjustment

Applied to the **mid** tier only, after the WBS cost range is computed. The low tier stays the optimistic in-house band. The high tier stays the specialist band and already prices full test parity.

Show three figures in the valuation doc: the unadjusted mid range, this adjustment, and the adjusted mid range.

| H           | Adjustment |
| ----------- | ---------- |
| below 40    | −10%       |
| 40–59       | 0%         |
| 60–79       | +5%        |
| 80 or above | +10%       |

The uplift is smaller than the discount. A reader who disagrees can subtract the adjustment line and recover the unadjusted range.

Caps, applied in order:

- An open Critical or High finding caps a positive adjustment at 0%. A negative adjustment stays negative.
- A `phi` or `ingest` subsystem at residual risk High caps a positive adjustment at 0%.
- The top of the adjusted mid range does not exceed the floor of the high tier.

### Residual risk per subsystem

Derived from criticality and the hardening gap. An override needs a one-line rationale in the valuation doc.

Branch coverage below **40%** is low. Unmeasured coverage is not treated as low.

| Situation                                                                                                                           | Rating |
| ----------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `phi`, `ingest`, `authz`, or `financial`, and branch coverage is low or any guarded route in that subsystem lacks a 403 denial test | High   |
| `commodity`, with the same gap                                                                                                      | Med    |
| No such gap                                                                                                                         | Low    |

Criticality and path prefixes live in [`scripts/measure/subsystems.ts`](scripts/measure/subsystems.ts). Longest prefix wins, so `services/cdr/sunoFeed/` is the file-feed row and the rest of `services/cdr/` stays on CDR core. A row includes the controllers and service trees for that feature, not only the route file: marketing services sit with the web row, org and user services with auth, Archimedes with VCP. Migrations, entities, `apps/api/src/db`, jobs, the assistant, and the ztheme showcase are left off the rows. The measure report lists how many production lines still match no prefix. The infra row's production lines are Terraform. Its alarm count is the alarms whose resource names match that row. Other rows count the alarms whose names match their hints.

---

## Moat decomposition

Re-rank the top assets when:

- A new adapter ships (likely becomes #1 or #2)
- A major analytics engine ships (VCP-style)
- Infra moves to a new compliance tier

Keep five entries max; focus on **avoided rebuild cost**, not LOC alone.

---

## What not to change

- The definition of replacement cost vs company valuation (in the valuation doc intro)
- This maintenance doc's workflow unless the process itself changes
- Rate assumptions in the valuation doc — keep them here only
- Hardening thresholds and adjustment bands — they live in this file and in `scripts/measure/score.ts`, and the two must match

---

## Agent / automation notes

When an agent refreshes the valuation:

1. Run `pnpm measure --coverage --integration --audit`. Paste the script's numbers into the tables. Do not guess counts, and do not guess coverage.
2. Leave a column as `n/m` when that measurement was skipped.
3. Exclude `_sandbox/` and `_localdata/` from all measurements (gitignored; may contain PHI). The script already does this.
4. Propose WBS deltas with brief rationale. Do not rewrite methodology prose.
5. Score dimensions 6 and 7 from the rubric, each with a cited evidence line. Residual risk comes from the rule above. An override gets its own one-line rationale.
6. Append a changelog row with the date, git SHA, H, API branch coverage, and the test-accompanied commit ratio. Update the header `As of` date and git SHA.
7. Do not commit unless the user explicitly requests it.

`pnpm test:scripts` runs the measurement unit tests and is part of the PR `validate` job. Coverage measure mode is a separate Vitest config (`scripts/measure/vitest.measure.config.ts`) that replaces `test.coverage` on a copy of each package config. The package configs that CI uses for its 90% gates are not edited.
