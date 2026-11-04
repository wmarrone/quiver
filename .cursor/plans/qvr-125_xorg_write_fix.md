# QVR-125 cross-org write fix (D14 probe result)

The build contract is [qvr-125_iwms_remaining_writes.plan.md](qvr-125_iwms_remaining_writes.plan.md). This file tracks the bug the D14 probe found, the fix that is going into QVR-125, and the follow-ups it leaves.

Base: `feat/agent-operable-quiver @ 1696e477`. The fix is uncommitted at the time of writing. No new branch; it lands on the rollup branch as a normal commit.

No PHI, hostnames, ARNs, account IDs, or secrets in this file, commits, or fixtures.

## Status

- **Probe (step 0):** run. The write succeeded, so the probe was marked `it.fails` and the build stopped, as D14 requires.
- **Ruling:** Mark agreed to fix the bug inside QVR-125 instead of filing a separate High bug. Thomas raises it with the reviewers at the merge review stage.
- **Fix:** written and tested. Not yet committed.
- **Step 1 core:** not started. It is not blocked by anything in this file.

## What the probe found

A portfolio `org_user` on a read edge, with `X-Org-Context=<member practice>`, could create and change contacts and vendors in the member practice.

The bug is wider than contacts and vendors:

- `orgContext` switches `effectiveOrgId` to the target on **any** grant, so reads work on a read edge.
- `resolveOpsWriteTarget` only checked the cross-org edge when the owner org differed from `effectiveOrgId`. After an `X-Org-Context` switch the owner **is** the effective org, so the check never ran.
- So every IWMS write was open to a read-edge user through the header: location tags, operating units, locations, equipment, contracts, licenses, org profile, documents, contacts, and vendors.
- Contacts and vendors don't use `resolveOpsWriteTarget` at all; they write to `effectiveOrgId` directly.

The MCP write tools were never exposed. QVR-124 D9 keeps them on the home org and they never send `X-Org-Context`. The exposure is the web session.

## The fix

One shared check, `assertEffectiveOrgWriteAccess` (`apps/api/src/services/operational/opsScopeWriteTarget.ts:135`). When `X-Org-Context` has switched orgs, it requires the same edge an owner-practice write already needs: `full` access, or a Support Service caller with any grant. Otherwise it returns 403 `/problems/cross-org-denied`. It shares `assertWriteEdge` (`:168`) with the existing owner-practice check (`assertCrossOrgWriteAccess`, `:153`). Home-org requests skip it.

It is called from:

| Caller | Where |
| --- | --- |
| `resolveOpsWriteTarget` (tags, operating units, locations, equipment, contracts, licenses) | `opsScopeWriteTarget.ts:50` |
| Contact create, update, delete | `contactController.ts:60`, `:130`, `:206` |
| Vendor create, update, delete | `vendorController.ts:87`, `:173`, `:277` |
| Org profile update and remove | `orgProfileController.ts:103` (`resolveProfileTargetOrgIdForWrite`) |
| Document create, confirm, update, delete | `documentController.ts:200`, `:320`, `:477`, `:540` |

## Tests

- **D14 probe**, now a normal `it` (`apps/api/src/__tests__/contacts/contactsVendors.api.integration.test.ts:286`). Six header writes (contact and vendor POST, PATCH, DELETE) return 403 `/problems/cross-org-denied`, and member rows are unchanged. A full-edge network admin still creates a member contact and patches a member vendor.
- **Wider regression**, new file `apps/api/src/__tests__/opsScope/opsXOrgContextWrite.api.integration.test.ts`:
  - A read-edge user is refused on location tag POST, PATCH, DELETE, operating unit POST, location POST, and org profile PATCH, and no member row changes. A GET through the same switch returns 200 first, so the 403s come from the write check.
  - A full-edge network admin writes a tag and an operating unit in the member.
  - A Support Service non-admin writes a tag in a covered practice.
- **Proven to catch the bug:** with only the five fix files stashed, the read-edge test in the new file fails with 201s.

## Verifying locally

From `apps/api`, with the test MySQL on port 3307:

```powershell
$env:QUIVER_INTEGRATION_DB="1"; $env:DB_HOST="127.0.0.1"; $env:DB_PORT="3307"
$env:DB_USER="root"; $env:DB_PASSWORD="root"; $env:DB_NAME="quiver_test"
pnpm exec vitest run src/__tests__/opsScope/opsXOrgContextWrite.api.integration.test.ts src/__tests__/contacts/contactsVendors.api.integration.test.ts
```

Expected: 7 of 8 pass. The one failure is "practice-group member can list/get/assign…", which fails without the fix too (see below).

To see the bug come back, stash the five fix files and run the same command, then `git stash pop`:

```powershell
git stash push -- src/services/operational/opsScopeWriteTarget.ts src/controllers/contactController.ts src/controllers/vendorController.ts src/controllers/orgProfileController.ts src/controllers/documentController.ts
```

## Regression check

- `tsc --noEmit` and `eslint` on the changed files: clean.
- Full `apps/api` vitest with the integration DB: 45 failures in 10 files, identical with and without the fix.
- `tests/integration/assistant`: 54 of 55 pass. The failure ("returns null for missing store rows…") also fails without the fix. The QVR-124 Support Service write test passes.

## Pre-existing failures (not caused by the fix)

The network and Support Service failures in `contactsVendors`, `opsPortfolioScoping`, `operatingUnits`, `orgProfile`, and `locations` are stale fixtures, not production bugs.

- Production orgs get one grant row per role from the `feature_default` template (`replaceOrgFeatureGrants`, called from `orgController.ts:291` and `createOrgFromScenario.ts`). A network's `org_admin` and `org_user` get `operational.facilities.manage` (`packages/types/src/featureAccessDefaults.ts:69-70`).
- These suites build orgs by hand and insert one `practice_manager` grant, a role that only exists on practices. Network and Support Service callers therefore get 403 at the feature guard.

The `users`, `cdr/ehrUsers`, `guestWorkflow`, and `entities` failures look unrelated and are not investigated here.

## Open items

- [ ] Commit the fix and both tests on `feat/agent-operable-quiver` (normal commit).
- [ ] Post the probe result and the fix on [QVR-125](https://linear.app/arrow-audiology/issue/QVR-125/agent-iwms-tools-35-create-and-update-for-the-remaining-iwms-records), with the new head.
- [ ] Update D14 and AC11 in the plan: the probe now asserts denial, the fix is in this ticket per Mark, and it covers every IWMS write through `X-Org-Context`.
- [ ] Update `docs/dev/access-control-audit.md` §2.3, the "Cross-org IWMS write" row (line 197). It describes only the owner-practice check; add the effective-org check and its callers.
- [ ] Before O2: switch the suites above to `replaceOrgFeatureGrants` in `makeOrg`, starting with `contactsVendors`, as its own small commit. O2 and O4 extend these suites with network and Support Service callers.
- [ ] Flag for QVR-127: with no header, a network can still act on member documents, because `findDocumentInOpsScope` (`apps/api/src/services/iwmsReads/documents.ts:201`) searches the whole ops scope.
- [ ] Mention at the merge review stage: the fix is part of QVR-125, per Mark.
