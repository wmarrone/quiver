# QVR-82 Billing: canPhi required, credential audit (plan only)

No application code in this change. The implementation is a later pull request, after this plan is approved.

Checked against `master` `7604305bf7189f48affc6006575c8b78466c0906`. Line numbers below were read on that commit. Where a review cited a different line, the action name is the anchor and the line is the re-read.

[QVR-84](https://github.com/arrow-audiology/quiver/pull/38) plan-only is merged. Its implementation is not on `master`. This page links to `.cursor/plans/qvr-84-audit-before-write.md` for the `requireAuditLog` contract. It does not restate that slice. [QVR-81](https://github.com/arrow-audiology/quiver/pull/39) plan-only is merged. This card does not edit that plan.

The card is the brief. `docs/research/QVR-81.md` suggested removing patient-name columns from billing search. Mark closed that finding. This plan does not remove those columns.

## Open questions

None blocking. Rulings on the card.

## Decision ledger

| Lock | What the plan does | Status |
| --- | --- | --- |
| M1 | This card ships on its own. QVR-81 order 4 does not make `canPhi` required. | Ruled. Keep separate. |
| Scope 2 | The billing customer-name permission is not built. No feature key, no grant, no guard change, no nav entry. | Removed. Mark 089e1f66. |
| M2 | EHR-id visibility for a billing user without PHI access. | Removed with scope 2. Mark 089e1f66. |
| M3 | Which roles would have received the billing-name permission. | Removed with scope 2. Mark 089e1f66. |
| B1 | Backfill of `org_feature_grant` for that key. | Removed with scope 2. Mark 089e1f66. There is no key to backfill. |
| C1 | `canPhi` on `patientSummaryRef` and `serializeInvoiceLineItem` is required. No default. | Kept. AC1. |
| C3 | Create, rotate, and reveal write an audit row or they do not happen. Update and deactivate stay as they are. | Kept. AC2, AC3. |
| F-3 | A reveal whose decrypt fails after the audit has resolved leaves `EXTERNAL_CREDENTIAL_REVEALED` and returns no password. The action name stays. | Accepted. Mark 089e1f66. AC7. |
| B2 | Existing `audit_log` rows stay as they are. No scrub, no backfill, no follow-up card. New rows for the three actions carry no secret, `preview`, or `previewPassword`. | Ruled: keep old rows. Mark f2708396. AC8. |
| C4 | Search `q` still matches patient name and patient EHR id. | Kept. AC9. |

## Removed with scope 2

Mark 089e1f66: a billing user without PHI access is not a user type. Every in-org user has PHI access. This slice does not add `financial.billing.customer-name`, does not read a checklist for it, and does not change who can open invoice, line-item, or payment routes.

The five billing routes stay on `requireAnyFeature(['cdr.clinical-review.read', 'bullseye.viewer'])` (`apps/api/src/routes/cdr.ts` line 31, mounted at lines 67–71). Both keys are in `PHI_FEATURE_KEYS` (`packages/types/src/featureAccessDecisions.ts` lines 27–34). `resolveEffectiveFeatures` marks those keys `granted: false` with reason `phi-restricted` when `canAccessPhi` is not true (`apps/api/src/services/featureAccess/resolveEffectiveFeatures.ts` lines 52–57). `requireAnyFeature` reads `granted` and answers 403 (`apps/api/src/services/authz/featureGuards.ts` lines 57–82). `docs/features-roles-and-shells.md` line 115 says route guards 403 on `phi-restricted`. This slice does not widen that guard and does not edit `featureGuards.ts` (QVR-81's identity freeze owns that file).

`QVR-82-AC4`, `QVR-82-AC5`, and `QVR-82-AC6` are removed. Those ids are not reused. The merged QVR-81 plan still gates orders 1–12 on an `it` whose title starts with `QVR-82-AC4` (`.cursor/plans/qvr-81-layering-remediation.md` lines 146–150, 215, 322, 340, and 375) and still describes a billing user without PHI access who holds the billing-name permission. This card does not land that test and does not edit the QVR-81 plan.

## Touched code

Implementation touches these files. This pull request touches none of them.

| File | Change |
| --- | --- |
| `apps/api/src/controllers/cdrInvoiceSerialize.ts` | Drop the `= true` default on `patientSummaryRef` (line 82) and `serializeInvoiceLineItem` (line 37). No `showCustomerName` parameter. Rewrite the comment at lines 77–81 so it describes the `canPhi === false` return shape and does not describe a billing user without PHI access. |
| `apps/api/src/routes/cdr.ts` | Rewrite the comment at lines 55–57. It currently says invoice, payment, and line-item routes stay reachable and that patient refs are redacted when `canAccessPhi` is false. A session without PHI access is 403 on those routes, as cited above. The guard lines do not change. |
| `apps/api/src/controllers/externalCredentialController.ts` | Create, rotate, and reveal call QVR-84's `requireAuditLog` in the order below. `appendRotation` (lines 335–352) takes the transaction `EntityManager` instead of a `DataSource`. Rotate resolves the host before that transaction. |
| Docs listed under [Docs](#docs) | Behavior sentences. Then `pnpm updocs`. |

No new `@quiver/types` key. No migration. No `packages/api-client` method. No web change. Invoice, line-item, and payment screens already render `displayFullName` when the API sends it (`InvoiceList`, `InvoiceDetailView`, `LineItemList`, `PaymentList`, `PaymentDetailView`). Callers of the two helpers already pass `canPhi`, so those call sites stay source-compatible once the default is gone.

`apps/api/src/services/authz/featureGuards.ts` is not edited.

### Callers of the serialize helpers

`patientSummaryRef` (`cdrInvoiceSerialize.ts` line 82, default `canPhi = true` today):

| Caller | Route | What the implementation passes |
| --- | --- | --- |
| `cdrInvoiceController.ts` line 144, invoice list | `GET /api/cdr/invoices` | `canPhi`, already passed |
| `cdrInvoiceController.ts` line 234, invoice detail | `GET /api/cdr/invoices/:slug` | `canPhi`, already passed |
| `cdrPaymentController.ts` line 164, payment list | `GET /api/cdr/payments` | `canPhi`, already passed |
| `cdrPaymentController.ts` line 241, payment detail | `GET /api/cdr/payments/:slug` | `canPhi`, already passed |
| `cdrVisitSerialize.ts` line 76, via `serializeVisitListItem` | `GET /api/cdr/visits` (PHI-gated at `cdr.ts` lines 63–66) | `input.canPhi`, already passed |
| `cdrPaymentSerialize.ts` line 10 | re-export only | no call |

`serializeInvoiceLineItem` (`cdrInvoiceSerialize.ts` line 35, default `canPhi = true` at line 37):

| Caller | What changes |
| --- | --- |
| `serializeInvoiceItem` line 125 | Already passes `canPhi` from its required input. Line `description` stays tied to `canPhi`. |
| `cdrInvoiceController.ts` line 343, line-item list | Already passes `p.canAccessPhi === true`. The required parameter is the only change on this call. |

The line-item list builds `{ slug, displayFullName, ehrId }` inline at lines 371–385. That block stays as it is. It does not gain a second name rule. `canPhi === false` there still returns a null display name and a null patient `ehrId`.

`serializeInvoiceItem` (line 101, `canPhi` required at line 107) and `serializePaymentItem` (`cdrPaymentSerialize.ts` line 32, `canPhi` required at line 39) already have no default. They stay that way.

`toCaptureSummary` (line 13) takes `includeRawPayload` with no default. It is not renamed and does not gain a default. Callers, unchanged: `serializeInvoiceItem` line 126, `serializePaymentItem` line 72, and `cdrPatientController.ts` lines 342, 364, 367, 471, and 547.

`locationRef` and `staffRef` have no `canPhi` parameter. Clinic and staff names on a billing row stay as they are today.

### Signature

```ts
export function patientSummaryRef(
  patient: CdrPatient,
  canPhi: boolean,
): { slug: string; displayFullName: string | null; givenName: string | null; familyName: string | null; ehrId: string | null }

export function serializeInvoiceLineItem(line: CdrLineItem, canPhi: boolean): CdrPatientInvoiceLineItem
```

No default on `canPhi`. `canPhi === true` returns today's object, including patient `ehrId`. `canPhi === false` returns today's redacted object: slug only on `patientSummaryRef`, and a null line `description` on `serializeInvoiceLineItem`. A null or empty name stays null.

## Credential audit

Create, rotate, and reveal today write the row or the plaintext first, then audit only inside `if (req.audit)`. On this master those branches are:

| Action | `if (req.audit)` | `log` action |
| --- | --- | --- |
| `EXTERNAL_CREDENTIAL_CREATED` | line 598 | line 601, `preview` in `details` at line 609 |
| `EXTERNAL_CREDENTIAL_ROTATED` | line 768 | line 771, `preview` in `details` at line 779 |
| `EXTERNAL_CREDENTIAL_REVEALED` | line 871 | line 874 |

A missing hook skips the audit and still returns 201, 200, or the password. On create and rotate, `log` runs after `dataSource.getRepository(...).save` (create line 578, rotate line 759), so a thrown `log` leaves the change stored.

`requireAuditLog` belongs to QVR-84. The contract is `.cursor/plans/qvr-84-audit-before-write.md` line 133: `apps/api/src/services/audit/requireAuditLog.ts` throws `AuditUnavailableError` when `req.audit` or `req.audit.log` is missing, then awaits `log`. This card calls that function. It does not add the file. The build waits until the QVR-84 `(implementation)` pull request has merged to `master`. Plan-only [PR 38](https://github.com/arrow-audiology/quiver/pull/38) is already merged and is not the gate. See [Deploy order](#deploy-order).

`AuditLogWriter.log` (lines 160–164) inserts through its own `DataSource` via `insertAppendOnlyAuditLogRow` (lines 143–148). It does not join the caller's `EntityManager`. The audit insert can commit while the credential transaction is still open. The order still fails closed, and the accepted crash direction is an audit row whose credential change never committed. The rejected direction is a committed credential change, or a revealed password, without a resolved audit.

**Shared prefix, create and rotate.** Resolve the host first. Create already does this at lines 516–519 and returns 404 before encrypt. Rotate today resolves the host at lines 762–766, after `save` (line 759) and `appendRotation` (line 760). That lookup moves to before encrypt and before `dataSource.transaction`. A missing host returns 404 and does not encrypt, save, append a rotation, or audit. If the lookup stayed after the saves inside the transaction callback, the 404 would return from the callback, the callback would resolve, and the rotation would commit with no audit.

If `req.audit` or `req.audit.log` is missing, respond 500 `/problems/internal-error` and do not encrypt, open the transaction, save, or append a rotation. The body has no password, ciphertext, or preview.

`putExternalCredentialPassword` (`apps/api/src/services/externalCredentials/ExternalCredentialSecretStore.ts` lines 21–27) returns a ciphertext string. It writes no second store. Call it only after the host and hook checks. If it throws, respond with today's `sendSecretWriteFailed` (502 `/problems/upstream-error`, lines 376–383) and do not open the transaction. No audit row is written for that failure, because no credential change is attempted.

**Inside the transaction.** The credential save and `appendRotation` use the `EntityManager` passed into the callback. They do not call `dataSource.getRepository`. `appendRotation` today takes a `DataSource` and calls `getRepository` (lines 335–352). Its signature takes that `EntityManager` instead. Create (line 589) and rotate (line 760) are the only callers. After those saves, still inside the callback, call `requireAuditLog` with the saved id. A thrown audit rejects the callback. TypeORM rolls the credential and rotation back. The handler responds 500, not 201 or 200. The transaction commits only after `log` resolves.

A crash after that audit insert has committed and before the credential transaction commits can leave `EXTERNAL_CREDENTIAL_CREATED` or `EXTERNAL_CREDENTIAL_ROTATED` with no committed credential change. That direction is accepted on both create and rotate. A failed audit does not leave a committed change.

The AC3 fake holds manager saves in a pending list and applies them to the committed store only when the callback resolves. A thrown callback drops the pending list. A save through `dataSource.getRepository` writes the committed store immediately. The throwing-audit case and the rotate missing-host case both read that committed store.

**Reveal.** The row id is already known, and the host is already resolved (lines 857–860) before decrypt. `requireAuditLog` runs before `getExternalCredentialPassword` (lines 863–868) and before `res.json`. A missing hook or a thrown `log` does not decrypt and does not send a body. The response is 500 `/problems/internal-error` with no password, ciphertext, or preview.

When `requireAuditLog` has resolved and decrypt then throws, the handler still calls `sendSecretUnavailable` (502 `/problems/upstream-error`, lines 366–373). The body is not the password. The `EXTERNAL_CREDENTIAL_REVEALED` row remains. That leftover row is accepted (Mark 089e1f66). The action is not renamed. AC7 pins it.

Success still sets `Cache-Control: no-store` and returns `{ username, password }`.

Update (`EXTERNAL_CREDENTIAL_UPDATED`, the `if (req.audit)` at line 682) and deactivate (`EXTERNAL_CREDENTIAL_DEACTIVATED`, the `if (req.audit)` at line 932) keep today's optional audit, including update's host lookup after save. They are outside this card.

Audit actions stay `EXTERNAL_CREDENTIAL_CREATED`, `EXTERNAL_CREDENTIAL_ROTATED`, and `EXTERNAL_CREDENTIAL_REVEALED`. `resourceType` stays `external_credential`. `resourceId` stays the numeric primary key. `details` on the object passed to `log` is the allowlist `slug`, `hostType`, `hostSlug`, and `label`. It does not carry `preview`, `previewPassword`, the password, the ciphertext, `rawPayload`, or any other secret. `previewPassword` can include leading and trailing password characters (`passwordPreview.ts`). The credential row and the rotation table still store `passwordPreview`. The API response still returns it. Only the new audit row omits it.

`redactDetails` (`AuditLogWriter.ts` lines 61–78) uses `isSensitiveKey` (lines 30–55). That test matches `password`, `token`, and `secret`. It does not match `preview`. The handler stops passing `preview`. It does not rely on the redactor. A key named `previewPassword` would match `password` and be stored as `[REDACTED]`. The handler does not pass that key either. AC8 reads the object passed to `log`, before the redactor.

The actor is the principal passed to `log`. `AuditLogWriter` stores `actorUserId` from `homeUserId`, `actorOrgId` from the home org, `effectiveOrgId`, and `actingAsUserId` (identity §8). The handler does not put a name, a patient id, or a secret in `details`.

Who may create, rotate, or reveal is unchanged, including while impersonating.

### Where audit details are written and read

This is the full set on this master. Existing rows are left as they are (Mark f2708396). This slice has no scrub, no backfill, and no follow-up card.

| Place | What it does with `details` |
| --- | --- |
| MySQL `audit_log.details` | The only application copy. `AuditLogWriter.log` builds the row in `buildAuditLogRowFromHttpRequest` (lines 91–137), runs `redactDetails`, and inserts through `insertAppendOnlyAuditLogRow`. `recordAuditEvent` and `appendAuditEvent` use that same insert (identity §8.1). Create, rotate, and reveal call `req.audit.log` only. |
| Append-only repository | `getAppendOnlyAuditLogRepository` (`apps/api/src/repositories/auditLogRepository.ts` lines 22–24). `update`, `delete`, `remove`, and `softDelete` throw. This slice does not add a writer that bypasses those guards. |
| Application logs | No copy. `AuditLogWriter` does not call a logger. `externalCredentialController.ts` does not log the audit payload. |
| Read API | None. Identity §12: there is no `GET /api/audit-logs`. The documented read is ad-hoc SQL against `audit_log`. This slice adds no reader. |
| In-repo readers | Tests that call `getRepository(AuditLog)` (`users.api.integration.test.ts`, `orgRelationships.api.integration.test.ts`, `guestWorkflow.api.integration.test.ts`, `questionnaireCore.api.integration.test.ts`). They are not a shipping path. |
| Shipped logs | No application code copies `audit_log.details` to CloudWatch, S3, or an export. CloudTrail (the org trail named in identity §12) records AWS API calls. It is not a writer of this JSON. This slice does not add a shipper and does not scrub a backup. |

`passwordPreview` on `external_credential` and `external_credential_rotation`, and `passwordPreview` on the credential HTTP response (`toResponse`, line 326), are the preview store outside `audit_log`. They stay. They are not a copy of audit `details`.

## Invariants

1. `canPhi` has no default on `patientSummaryRef` or `serializeInvoiceLineItem`. Omitting it does not type-check.
2. `canPhi === true` is unchanged on every caller, including patient `ehrId`, line description, capture raw payload, and payment description.
3. `canPhi === false` on those two helpers returns today's redacted object. No permission fills the name.
4. The route guards on the five billing routes do not change. No non-billing route loses `requirePhiAccess`. `featureGuards.ts` is not edited.
5. Search `q` on invoices, line items, and payments still matches patient given name, family name, display name, and patient EHR id.
6. Create, rotate, and reveal do not commit a credential change, and reveal does not return a password, unless `requireAuditLog` has resolved.
7. A reveal whose decrypt fails after that audit has resolved returns 502 with no password, and the `EXTERNAL_CREDENTIAL_REVEALED` row remains.
8. New `details` passed to `log` for those three actions are `slug`, `hostType`, `hostSlug`, and `label` only. They carry no secret, `preview`, or `previewPassword`.
9. Existing `audit_log` rows are not updated, deleted, or backfilled. This slice has no scrub and no follow-up card for one.
10. Update and deactivate are unchanged.
11. Rotate resolves the host before the transaction. A missing host is 404 and commits nothing.
12. Credential and rotation saves in create and rotate go through the transaction `EntityManager`.
13. No new feature key, sidebar item, API client method, or migration. No `org_feature_grant` write. No Terraform, IAM, or AWS write.
14. Fixtures are synthetic. No patient, practice, host, account id, ARN, or secret in tests or in the pull request body.

## Attack surface

| Surface | What stays true |
| --- | --- |
| Invoice, line-item, payment routes | Still `cdr.clinical-review.read` or `bullseye.viewer`. Still no `requirePhiAccess` on those five mounts. Wrong org stays 404. This slice adds no permission and does not open the routes to a session the guard already rejects. |
| Serializers | `canPhi` is required. `true` returns today's object. `false` returns today's redacted object. DOB, address, contact, and clinical fields stay off the JSON. |
| Search | Name and patient EHR id still match `q`. This card does not widen the filter and does not remove it. |
| Visits, patients, devices, measures | `requirePhiAccess` stays. The visit serializer keeps passing `canPhi` through. This slice adds no flag that puts a name on those responses. |
| Bullseye and financial ledger | Not callers of these helpers. The ledger already requires `requirePhiAccess`. This card does not change it. |
| Credentials | Create, rotate, and reveal fail closed. The reveal body is unchanged on success. New audit details are the allowlist. Existing audit rows stay. The row and the rotation table still store the preview. Update and deactivate keep today's optional audit. Ciphertext stays in the column. The password is not logged. |
| QVR-84 | Owns `requireAuditLog` and `AuditUnavailableError`. This card calls them after the QVR-84 `(implementation)` pull request is on `master`. It does not add that file. |
| QVR-81 | Its merged plan still waits on `QVR-82-AC4`. This card does not land that test. Order 8, when it later extracts credentials, should keep the order this card leaves. See [Carry to QVR-81](#carry-to-qvr-81). |

## Deploy order

The only build dependency is the QVR-84 `(implementation)` pull request merging to `master`. That merge is what puts `requireAuditLog` and `AuditUnavailableError` on `master`. As of this plan, no pull request with that title suffix is open, and `apps/api/src/services/audit/` holds `AuditLogWriter.ts`, `guestAudit.ts`, and `recordAuditEvent.ts` only.

1. The QVR-84 `(implementation)` pull request merges to `master`. This card does not vendor a copy of `requireAuditLog.ts`. The implementation fails the import if that file is absent.
2. This card's implementation pull request, after that merge. The whole card waits. AC1 is not split ahead of the credential work.

Plan-only PR 38 does not satisfy step 1.

No web release ahead of the API. No migration, so there is no `feature_default` ordering step. No Terraform, no IAM change.

The migration slot the previous draft named is taken: `1745645100073-AddOrgScopedSecretCiphertext.ts`. The newest migration on this master is `1745645100116-AssistantOauthGrant.ts`. This slice adds no migration and reserves no timestamp.

## Carry to QVR-81

Not a requirement of this card, and this plan does not edit `.cursor/plans/qvr-81-layering-remediation.md`.

When QVR-81 order 8 extracts `externalCredentialController`, that pull request should keep the order this card leaves: reveal calls `requireAuditLog` before decrypt, and create and rotate save through the transaction manager and roll back if that audit throws. A decrypt failure after a resolved reveal audit leaves the `EXTERNAL_CREDENTIAL_REVEALED` row. Order 8 should not copy the remaining `if (req.audit)` skips on update and deactivate. This card does not do that extraction.

QVR-81's gate that scans for `QVR-82-AC4`, and its characterization of a billing user without PHI access, are QVR-81's to revise. This card's removed ids stay removed.

## Tests

Each criterion has an id, an entry point, and a named failing change. AC4, AC5, and AC6 are removed and are not reused.

| Id | Status |
| --- | --- |
| QVR-82-AC4 | Removed. Mark 089e1f66. |
| QVR-82-AC5 | Removed. Mark 089e1f66. |
| QVR-82-AC6 | Removed. Mark 089e1f66. |

| Id | Entry point | Test | Named failing change |
| --- | --- | --- | --- |
| QVR-82-AC1 | `patientSummaryRef` and `serializeInvoiceLineItem`, via `pnpm typecheck` | `apps/api/src/controllers/__tests__/patientSummaryRef.test.ts`, title `QVR-82-AC1 omitted canPhi does not type-check`. `apps/api/src/controllers/__tests__/cdrInvoiceSerialize.test.ts`, title `QVR-82-AC1 omitted line canPhi does not type-check`. Each puts `@ts-expect-error` on a call that omits `canPhi`. The same files keep today's `toEqual` for `canPhi: true` and for `canPhi: false`. Both files sit under `apps/api/src`, which `apps/api/tsconfig.json` includes. The CI check is the `pnpm typecheck` step in the `validate` job of `.github/workflows/ci-pr.yml` (`turbo run typecheck`, then `apps/api` `tsc --noEmit`). `pnpm test` does not run the type checker. | Restoring `= true` makes `@ts-expect-error` unused. That step fails. |
| QVR-82-AC2 | Credential create, rotate, and reveal handlers | `apps/api/src/__tests__/externalCredentials/externalCredentialController.test.ts`, title `QVR-82-AC2 create, rotate, and reveal write an audit row`. Today's create assertion only checks the action (`expect.objectContaining({ action: 'EXTERNAL_CREDENTIAL_CREATED' })` at line 266). For each action, `log` is called with that action, `resourceType: 'external_credential'`, the credential id, and `details.slug`. The second argument is the principal (`homeUserId` is the actor). | Deleting the `requireAuditLog` call fails the assertion. |
| QVR-82-AC3 | Same handlers, including rotate when the host lookup returns null | Same file, title `QVR-82-AC3 missing or throwing audit does not create, rotate, or reveal`. Missing `req.audit`, and separately a `log` that throws, for create, rotate, and reveal. Response is 500 `/problems/internal-error` with no password, ciphertext, or preview. Reveal does not call decrypt. Create and rotate: `dataSource.transaction` hands the callback an `EntityManager`. That manager's `save` appends to a pending list. The committed store changes only when the callback resolves. A throw drops the pending list. The test reads the committed store: no new credential row, and the rotated ciphertext is still the old value. A separate case resolves the rotate host as null: response is 404, the transaction callback is not entered, and the committed store is unchanged. | A missing-hook branch that continues fails. A save that skips the manager fails the committed-store assertion. A rotate that saves before the missing-host 404 fails that case. |
| QVR-82-AC7 | Reveal handler, decrypt throws after the audit resolves | Same file, title `QVR-82-AC7 failed decrypt leaves the reveal audit row`. `requireAuditLog` resolves. `getExternalCredentialPassword` throws. Response is 502 `/problems/upstream-error` with no password. `log` was called with `EXTERNAL_CREDENTIAL_REVEALED`. | Moving the audit back to after decrypt, so the throw skips the row, fails. Returning the password fails. |
| QVR-82-AC8 | The `details` object create, rotate, and reveal pass to `log` | Same file, title `QVR-82-AC8 new credential audit details carry no secret or preview`. For each of the three actions, the keys of `details` are `slug`, `hostType`, `hostSlug`, and `label`. The object has no `preview`, no `previewPassword`, and no password, ciphertext, or secret field. Values do not contain the password or the ciphertext. | Adding `preview`, `previewPassword`, or a secret field fails. |
| QVR-82-AC9 | Invoice list, line-item list, and payment list `q` predicates | `apps/api/src/controllers/__tests__/cdrBillingSearch.test.ts`, title `QVR-82-AC9 billing search still matches patient name and patient EHR id`. Drives the three list handlers with a query-builder fake and a non-empty `q`. The `andWhere` string includes `patient.givenName`, `patient.familyName`, `patient.displayFullName`, and `patient.ehrId`. Predicates on this master: `cdrInvoiceController.ts` lines 74–76, line-item list lines 313–315, `cdrPaymentController.ts` line 86. No existing test covers them. | Deleting any of those four patient columns from any of the three predicates fails. |

## Docs

Update these sentences in the implementation pull request, then run `pnpm updocs`. Both files are on the operator-docs manifest.

- `docs/clinical-data-repository-architecture.md` line 412. It says invoice and payment rows use `patientSummaryRef` when `canAccessPhi` is false. Say `canPhi` is required and has no default. When it is false, `patientSummaryRef` returns the slug and nulls the name fields and patient `ehrId`. This card does not add a permission that fills the name.
- `docs/external-credentials.md` lines 22 and 84. They put `preview` in audit details and tell the reader to prefer `preview` there. New create, rotate, and reveal audit rows name the actor, the action, and the credential slug, host, and label. They do not carry `preview`, `previewPassword`, or the password. Existing `audit_log` rows are left as they are. The credential row and the rotation table still store the preview.

`docs/features-roles-and-shells.md` and `docs/persona-capabilities.md` are unchanged. There is no new key. `docs/dev/access-control-audit.md` is a findings log. It is not edited.

## Out of scope

- The billing customer-name permission, its feature key, grant defaults, backfill, nav entry, and AC4, AC5, and AC6.
- Changing billing route guards or `featureGuards.ts`.
- QVR-81 layering, its `QVR-82-AC4` gate, and the order-8 extraction. This card does not edit that plan.
- QVR-84's `requireAuditLog`, lock, cohort recompute, and appointment-type PATCH. This card calls the function after the QVR-84 `(implementation)` pull request merges. It does not add the file.
- Removing patient columns from billing search.
- Scrubbing, redacting, or backfilling existing `audit_log` rows, and any follow-up card for that.
- Update and deactivate audit.
- Financial ledger, Bullseye, and patient chart responses.
- A new screen, a new client method, a migration, Terraform, or an IAM change.
