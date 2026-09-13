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
3. Run the [measurement commands](#measurement-commands) below.
4. Update the **Measured size** and **Breakdown by area** tables in `CODEBASE_VALUATION.md`.
5. Review the **subsystem WBS** — adjust person-months for new, removed, or materially changed subsystems (see [WBS rules](#wbs-update-rules)).
6. Recompute **cost ranges** from person-months × [rate assumptions](#rate-assumptions).
7. Update **complexity factors** and **moat decomposition** if material changes occurred.
8. Append a row to the **Changelog** table in `CODEBASE_VALUATION.md`.
9. Commit both files together with message like: `docs: refresh codebase valuation (YYYY-MM-DD)`.

---

## Measurement commands

Run from the repo root. All commands exclude `node_modules/`, `dist/`, `.turbo/`, `.next/`, `_sandbox/`, and `_localdata/`.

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

# API surface
find apps/api/src/routes -name "*.ts" | wc -l
find apps/api/src/services -name "*.ts" ! -name "*.test.ts" | wc -l

# UI components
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

Use these when adjusting the subsystem table in `CODEBASE_VALUATION.md`. Ranges are person-months of focused engineering; add ~30% if test parity at HIPAA-grade confidence is required.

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
- [ ] Previously stubbed features now in production?
- [ ] Bus factor improved (additional committers with domain knowledge)?
- [ ] Architecture docs added or stale?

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

---

## Agent / automation notes

When an agent refreshes the valuation:

1. Run the measurement commands; paste results into tables — do not guess counts.
2. Exclude `_sandbox/` and `_localdata/` from all measurements (gitignored; may contain PHI).
3. Propose WBS deltas with brief rationale; do not rewrite methodology prose.
4. Append changelog row; update header `As of` date and git SHA.
5. Do not commit unless the user explicitly requests it.

A future `scripts/measure-codebase.sh` could wrap the commands above; until then, copy-paste from this doc is the source of truth.
