---
name: CI Workflow Hardening
overview: Apply the five hardening recommendations from the post-TanStack audit to `.github/workflows/*` plus a new `.github/dependabot.yml`. All five items go into a single PR organized as three logical commits.
todos:
  - id: resolve_shas
    content: Resolve current commit SHAs for pnpm/action-setup@v5, hashicorp/setup-terraform@v4, docker/setup-buildx-action@v4, aws-actions/configure-aws-credentials@v6, aws-actions/amazon-ecr-login@v2 via gh api
    status: pending
  - id: edit_ci_pr
    content: "Edit .github/workflows/ci-pr.yml: add workflow-level permissions: contents: read, swap third-party actions to SHA pins with version comments, fix stale pnpm@10.33.2 comment to pnpm@11.1.1"
    status: pending
  - id: edit_deploy_test
    content: "Edit .github/workflows/deploy-test.yml: split workflow vs job permissions (id-token: none at workflow, write at job), swap third-party actions to SHA pins with version comments, fix stale pnpm@10.33.2 comment"
    status: pending
  - id: create_dependabot
    content: Create .github/dependabot.yml with weekly grouped github-actions updates
    status: pending
  - id: validate
    content: Validate both workflow files with actionlint (install via brew if missing); confirm gh workflow list still shows both workflows
    status: pending
  - id: commit_and_pr
    content: Stage as three logical commits (SHA pins; permissions tightening; dependabot + comment fixes); open single PR citing CVE-2026-45321 and the audit
    status: pending
isProject: false
---

# CI Workflow Hardening (post-TanStack audit)

## Scope

Five items, three files (one new), one PR. No application code touched.

- [.github/workflows/ci-pr.yml](.github/workflows/ci-pr.yml) - permissions, stale comment
- [.github/workflows/deploy-test.yml](.github/workflows/deploy-test.yml) - SHA pins, permissions scoping, stale comment
- `.github/dependabot.yml` - new, manages SHA-pin upgrades

## Threat-model recap (one-liner per item)

```mermaid
flowchart LR
    A["Pinned tag\n(actions/foo@v5)"] -->|"tag re-pointed by attacker\n(tj-actions, Mar 2025)"| B[Malicious code runs in CI]
    C["Pinned SHA\n(actions/foo@b4ffde6)"] -->|immutable| D[Original code runs]
    E["id-token: write at workflow"] -->|"new job inherits silently"| F[Larger OIDC blast radius]
    G["id-token: write at job"] -->|scoped| H[Minimal blast radius]
```

## Items and exact changes

### Item 1 - SHA-pin all third-party actions

User chose "all third-party": pin everything not under `actions/*`. Pin format follows the Dependabot-recognized convention `@<sha> # <version>` so Dependabot can keep them current.

Actions to pin (5 references in `deploy-test.yml`, 1 in `ci-pr.yml`, plus 2 in the integration/migration jobs of `ci-pr.yml`):

- `pnpm/action-setup@v5` (3 occurrences in `ci-pr.yml`, 1 in `deploy-test.yml`)
- `hashicorp/setup-terraform@v4` (1 in `ci-pr.yml`, 1 in `deploy-test.yml`)
- `docker/setup-buildx-action@v4` (1 in `deploy-test.yml`)
- `aws-actions/configure-aws-credentials@v6` (1 in `deploy-test.yml`)
- `aws-actions/amazon-ecr-login@v2` (1 in `deploy-test.yml`)

Left on tags (per user's "third-party only" choice):

- `actions/checkout@v5`
- `actions/setup-node@v5`

Resolution mechanic during execution: for each action, run `gh api repos/<owner>/<repo>/commits/<tag> --jq .sha` to get the commit SHA the tag currently points at. Must be done at execution time, not now, so the SHA is fresh.

### Item 2 - Add explicit `permissions:` block to `ci-pr.yml`

Insert at workflow level (between `concurrency:` and `jobs:`):

```yaml
permissions:
  contents: read
```

This pins to the minimum even if the org/repo default is "Read and write". Verify via Settings -> Actions -> Workflow permissions before/after.

### Item 3 - Scope `id-token: write` to the `deploy` job in `deploy-test.yml`

Current ([.github/workflows/deploy-test.yml lines 40-42](.github/workflows/deploy-test.yml)):

```yaml
permissions:
  id-token: write
  contents: read
```

Change to:

```yaml
permissions:
  id-token: none
  contents: read

jobs:
  deploy:
    permissions:
      id-token: write
      contents: read
    # ...rest unchanged
```

The blast radius today is identical (single-job workflow), but this is a structural fix that protects the workflow when a second job is added later.

### Item 4 - Fix stale pnpm version comments

Both files have a comment claiming `package.json packageManager (pnpm@10.33.2)`. The actual value in [package.json](package.json) is `pnpm@11.1.1+sha512.d1fdf...`. Update both comments:

- [.github/workflows/ci-pr.yml lines 18-19](.github/workflows/ci-pr.yml)
- [.github/workflows/deploy-test.yml lines 62-64](.github/workflows/deploy-test.yml)

### Item 5 - New `.github/dependabot.yml`

Manages the SHA pins from item 1. Weekly grouped PRs to avoid PR noise.

```yaml
version: 2
updates:
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: weekly
      day: monday
    groups:
      github-actions:
        patterns:
          - "*"
    open-pull-requests-limit: 5
    commit-message:
      prefix: "ci"
      include: scope
```

Not adding the `npm` ecosystem to dependabot - the new `pnpm-workspace.yaml` `minimumReleaseAge: 10080` already provides the equivalent control via cooldown, and adding npm dependabot here would conflict with pnpm's lockfile semantics.

## Execution order

1. **Resolve SHAs** for all 5 third-party actions in parallel via `gh api`.
2. **Edit `ci-pr.yml`**: workflow-level `permissions: contents: read`, fix pnpm comment, swap action refs to `<sha> # <version>` form.
3. **Edit `deploy-test.yml`**: split workflow/job permissions, fix pnpm comment, swap action refs.
4. **Create `dependabot.yml`**.
5. **Validate**: run `actionlint` (install via `brew install actionlint` if missing) on both workflow files. As a fallback, parse the YAML with a one-liner to confirm syntax.
6. **Verify gh recognises the workflows**: `gh workflow list` should still show both.

## Commit / PR strategy

Single PR, three logical commits to keep review focused:

1. `ci: pin third-party actions to commit SHAs` (item 1, both files)
2. `ci: tighten workflow permissions and scope id-token to deploy job` (items 2 + 3, both files)
3. `ci: add Dependabot for action SHA upgrades; fix stale pnpm comments` (items 4 + 5)

PR body cites the TanStack postmortem (CVE-2026-45321) and the audit transcript so the why is documented for future reviewers.

## Risks and rollback

- **SHA-pin breakage**: resolving a wrong SHA (e.g. annotated tag vs lightweight tag) makes the action fail to fetch. Mitigation: `gh api .../commits/<tag>` always returns the resolved commit SHA. CI run on the PR will catch any mistake before merge.
- **Permissions reduction breakage**: dropping `contents` to `read` in `ci-pr.yml` could break a step that writes (e.g. uploading artifacts with the GH token). None of the current steps need write; CI will fail loudly if that's wrong.
- **Dependabot first run**: will likely open a PR within 24h showing the SHA pins as "current" - expected, ignore the first one if no actual updates are needed.

## What this plan does _not_ cover

- The repo-default Workflow Permissions setting at `https://github.com/arrow-audiology/quiver/settings/actions`. That's a UI-only setting; flag for the user to verify but cannot be set from code.
- Branch protection on `master` (orthogonal to the TanStack pattern but worth a separate audit).
- The OIDC trust policy for `AWS_DEPLOY_TEST_ROLE_ARN` - already correctly pinned to `ref:refs/heads/master` per the comment in `deploy-test.yml`, no change needed.
