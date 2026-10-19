# QVR-82 Billing customer name, required canPhi, credential audit (plan only)

No application code in this change. The implementation is a later pull request, after this plan is approved.

Checked against `master` `7604305b`. Line numbers below were read on that commit. [QVR-81](https://github.com/arrow-audiology/quiver/pull/39) (`.cursor/plans/qvr-81-layering-remediation.md`) and [QVR-84](https://github.com/arrow-audiology/quiver/pull/38) (`.cursor/plans/qvr-84-audit-before-write.md`) are in review. This page links to them where they touch the same code. It does not restate their slices.

The card is the brief. `docs/research/QVR-81.md` suggested removing patient-name columns from billing search. Mark closed that finding. This plan does not remove those columns.

## Open questions

M1 and M2 are ruled. They stay on the card defaults. M3 stays on that default too, and including `practice_provider` and `practice_pcc` is still Mark's open call. The backfill of existing orgs is the other open call for Mark. This slice does not build the backfill.

**M1. Keep this card, or fold it into the QVR-81 invoice and payment slice?** Ruled: keep it separate so it can ship first. QVR-81 order 4 (S3) does not absorb this work. QVR-81 already waits on `QVR-82-AC4` before orders 1–12 merge. This plan does not add that gate.

**M2. Name only, or name and EHR id?** Ruled: name only. When `canAccessPhi` is false, `patient.ehrId` stays null even if the billing-name permission is granted. Invoice, line, and payment document numbers (`invoice.ehrId`, `line.ehrId`, payment `ehrId`) are unchanged. They are not the patient EHR id.

**M3. Which roles get the billing-name permission?** The default stands: only the existing financial or billing roles that can already open the invoice, line-item, and payment views, and nobody else. The cells are listed under [Grants](#grants). This slice seeds `feature_default` only. `practice_provider` and `practice_pcc` are part of Mark's open call. The default includes both, because each can already open these views and each holds `financial.dashboard.practice`. Mark can take either role off without reopening the other cells.

**B1. Backfill existing orgs?** Open. Mark's call. A later backfill would insert the live grant for orgs that already exist. How that would plug in is under [Later backfill](#later-backfill). It does not run unless Mark says to run it, and it is not part of this slice.

## Decision ledger

| Lock | What the plan does | Status |
| --- | --- | --- |
| M1 | This card ships on its own. QVR-81 order 4 does not make `canPhi` required and does not change billing visibility. | Ruled. PM. Separate. |
| M2 | Patient `ehrId` stays null without PHI access. Name fields on the existing billing DTOs are filled when the permission is held. | Ruled. PM. Name only. |
| M3 | Feature key `financial.billing.customer-name`, granted only on the cells in [Grants](#grants). Not a route guard. Not in `PHI_FEATURE_KEYS`. This slice seeds `feature_default` only. `practice_provider` and `practice_pcc` stay in the default, and whether they keep the key is Mark's open call. | Default stands. Provider and PCC are Mark's open call. |
| B1 | Existing orgs are not backfilled here. A later insert into `org_feature_grant` is described under [Later backfill](#later-backfill) and runs only if Mark says to run it. | Open. Mark's call. Not this slice. |
| C1 | `canPhi` on `patientSummaryRef` and `serializeInvoiceLineItem` is required. No default. | Card scope 1. |
| C2 | The name is a catalog feature, read from the acting user's own org checklist. `canPhi` is not dropped. | Card scope 2. |
| C3 | Create, rotate, and reveal write an audit row or they do not happen. Update and deactivate stay as they are. | Card scope 3. |
| C4 | Search `q` still matches patient name and patient EHR id. Mark's ruling stands. | Card history. |

## Touched code

Implementation touches these files. This pull request touches none of them.

| File | Change |
| --- | --- |
| `packages/types/src/featureCatalog.ts` | Add `financial.billing.customer-name` to `FEATURE_KEYS`, `FEATURES`, and the `financial-dashboard` set. `navSection: 'dashboard'` so the access family is `financial`. |
| `packages/types/src/featureAccessDefaults.ts` | `defaultFeatureEnabled` returns true only for the [Grants](#grants) cells. |
| `packages/types/src/featureAccessGrants.ts` | Add the key to `PLATFORM_ADMIN_EXCLUDED_FEATURE_KEYS`. |
| `apps/api/src/migrations/<next after 1745645100072>-BillingCustomerNameFeature.ts` | Insert `feature_default` rows for those cells. No `org_feature_grant` writes. Same shape as `1745645100071-NetworkClinicalTemplate.ts`. |
| `apps/api/src/controllers/cdrInvoiceSerialize.ts` | Required `canPhi`. `patientSummaryRef` gains a required `showCustomerName` boolean. |
| `apps/api/src/controllers/cdrInvoiceController.ts` | Resolve the feature once per request. Pass it into the patient ref on list, detail, and the line-item list. |
| `apps/api/src/controllers/cdrPaymentController.ts` | Same, on payment list and payment detail. |
| `apps/api/src/controllers/cdrVisitSerialize.ts` | Pass `false` for `showCustomerName`. The visit helper does not take the permission. |
| `apps/api/src/controllers/externalCredentialController.ts` | Create, rotate, and reveal call QVR-84's `requireAuditLog` inside the fail-closed order below. This card does not add that function. |
| `apps/web/src/shells/navRegistry.tsx` | One `FEATURE_NAV_LINKS` entry. The type is `Record<FeatureKey, NavLinkDefinition>`, so the key does not compile without it. |
| `apps/web/src/shells/buildFeatureNavGroups.ts` | Skip the key, the same way `vcp.planner` is skipped at line 126. It is not a screen. |
| Docs listed under [Docs](#docs) | Behavior sentences. Then `pnpm updocs`. |

No new `packages/api-client` method. Invoice, line-item, and payment clients already return nullable name fields, and the billing screens already render `displayFullName` when it is present (`InvoiceList`, `InvoiceDetailView`, `LineItemList`, `PaymentList`, `PaymentDetailView`). No billing view component changes.

`apps/api/src/services/authz/featureGuards.ts` is not edited. QVR-81's identity freeze owns that file. The permission is not a new guard and is not added to the route.

### Callers of the serialize helpers

`patientSummaryRef` (`cdrInvoiceSerialize.ts` line 82, default `canPhi = true` today):

| Caller | Route | What the implementation passes |
| --- | --- | --- |
| `cdrInvoiceController.ts` line 144, invoice list | `GET /api/cdr/invoices` | `canPhi`, and `showCustomerName` from the checklist |
| `cdrInvoiceController.ts` line 234, invoice detail | `GET /api/cdr/invoices/:slug` | same |
| `cdrPaymentController.ts` line 164, payment list | `GET /api/cdr/payments` | same |
| `cdrPaymentController.ts` line 241, payment detail | `GET /api/cdr/payments/:slug` | same |
| `cdrVisitSerialize.ts` line 76, via `serializeVisitListItem` | `GET /api/cdr/visits` (PHI-gated) | `canPhi`, and `showCustomerName: false` always |
| `cdrPaymentSerialize.ts` line 10 | re-export only | no call |

`serializeInvoiceLineItem` (`cdrInvoiceSerialize.ts` line 35, default `canPhi = true` today):

| Caller | What changes |
| --- | --- |
| `serializeInvoiceItem` line 125 | Already passes `canPhi` from its required input. No name flag. Line `description` stays tied to `canPhi`. |
| `cdrInvoiceController.ts` line 343, line-item list | Already passes `p.canAccessPhi === true`. The required parameter is the only change on this call. |

The line-item list does not use `patientSummaryRef` for the patient. It builds `{ slug, displayFullName, ehrId }` inline at lines 371–385. That block learns the same name rule and keeps that three-key shape. It does not grow `givenName` or `familyName`. Switching it to `patientSummaryRef` would add keys on the PHI response, which AC1 forbids.

`serializeInvoiceItem` (line 101) and `serializePaymentItem` already require `canPhi` with no default. They stay that way. They do not gain `showCustomerName`. Patient name is applied at the controller call sites above, not inside the money serializer.

`toCaptureSummary` (line 13) takes `includeRawPayload` with no default. It is not renamed and does not gain a default. Callers, unchanged: `serializeInvoiceItem` line 126, `serializePaymentItem` line 72, and `cdrPatientController.ts` lines 342, 364, 367, 471, and 547. Those patient-chart callers are not billing routes.

`locationRef` and `staffRef` have no `canPhi` parameter. Clinic and staff names on a billing row stay as they are today.

### Signature

```ts
export function patientSummaryRef(
  patient: CdrPatient,
  canPhi: boolean,
  showCustomerName: boolean,
): { slug: string; displayFullName: string | null; givenName: string | null; familyName: string | null; ehrId: string | null }

export function serializeInvoiceLineItem(line: CdrLineItem, canPhi: boolean): CdrPatientInvoiceLineItem
```

No defaults on either boolean. `canPhi === true` returns today's object, including patient `ehrId`, and ignores `showCustomerName`. `canPhi === false` and `showCustomerName === true` fills `displayFullName`, `givenName`, and `familyName` from the row and leaves `ehrId` null (M2). Both false returns today's redacted object: slug only, every other field null.

A null or empty name stays null. The helper does not invent a placeholder.

## Billing-name permission

The permission is the feature key `financial.billing.customer-name`. Label: "Billing customer name". Description: show the patient name on invoice, line-item, and payment responses when the session cannot see other clinical fields.

ADR-0004 is the grant model. A second permission table or a third guard is not added. The invoice routes stay on `requireAnyFeature(['cdr.clinical-review.read', 'bullseye.viewer'])` (`apps/api/src/routes/cdr.ts` lines 31 and 67–71). They do not gain `requireFeature` for this key and they do not gain `requirePhiAccess`. A user without the key still opens the views and still receives a null name (AC5). A 403 would take the view away from someone who can open it today.

Each billing handler constructs `FeatureAccessResolver` with the request `DataSource` and `principal` and calls `isFeatureEnabled('financial.billing.customer-name')` once. That class reads `principal.orgId` and `principal.roleKeys` (`FeatureAccessResolver.ts` lines 39–49), which is the acting user's own checklist (identity §6.5). The controller does not query `org_feature_grant` itself and does not read `X-Org-Context`.

The key is not added to `PHI_FEATURE_KEYS`. `resolveEffectiveFeatures` sets `granted: false` with reason `phi-restricted` for those keys when `canAccessPhi` is not true (`resolveEffectiveFeatures.ts` lines 52–57). Putting this key on that list would make the permission unreachable for the users the card is for. The handler reads the checklist, not the PHI decision.

`navSection: 'dashboard'` puts the access family at `financial` (`accessFamilyForFeature`). The investor wizard's clinical-off preset does not have to carry this key, and the key is not a clinical feature. `scope-none` may hide a business-family nav item. It does not clear `granted`, and this key is not rendered in the nav anyway. CDR invoice routes stay practice-wide.

### Grants

A cell is on only when `defaultFeatureEnabled` is already true for a key that opens these routes (`cdr.clinical-review.read` or `bullseye.viewer`) and for a financial dashboard key. Measured from `featureAccessDefaults.ts` on this master:

| Org type | Role | Route key already on | Financial key already on | This key |
| --- | --- | --- | --- | --- |
| Audiology practice (2), ENT practice (3) | `practice_manager` | clinical review and Bullseye viewer | `financial.dashboard.practice` | on |
| Audiology practice (2), ENT practice (3) | `practice_provider`, `practice_pcc` | clinical review and Bullseye viewer | `financial.dashboard.practice` | on in the default. Mark's open call under M3. |
| Network (1) | `org_admin`, `org_user` | clinical review and Bullseye viewer | `financial.dashboard.portfolio` | on |
| Investor (7) | `org_admin`, `org_user` | clinical features off | portfolio dashboard on | off. They cannot open these routes. |
| Support service (5) | `org_admin`, `org_user` | clinical features off | portfolio dashboard on | off. Billing partners who cannot open these routes do not gain the route or the key. |
| Platform (0) | `platform_admin`, `platform_user` | not a financial role | | off. The key is in `PLATFORM_ADMIN_EXCLUDED_FEATURE_KEYS`, so `buildPlatformAdminGrantRows` does not turn it on. |

Impersonation sets `canAccessPhi` true (identity §6). An operator acting as a user already receives the full name through `canPhi`, not through this key.

The migration inserts `feature_default` for the "on" cells only. `down` deletes those rows. It does not insert or update `org_feature_grant`. Template edits do not cascade (`docs/features-roles-and-shells.md` §5.1). New orgs materialize the checklist from `feature_default`. Until B1 is run, an existing org gets the key when an operator applies the template. Tests insert the grant row themselves.

## Later backfill

Not this slice. The implementation pull request does not add a migration, a route, or a job that writes `org_feature_grant`. Shipping this card does not grant the key on orgs that already exist.

**Where the grant would go.** One row in `org_feature_grant` per active org whose type is an "on" cell above, for each role on that cell. `feature_key` is `financial.billing.customer-name` and `enabled` is true. Investor, support service, and platform orgs are skipped. An org with `deactivated_at` set is skipped, the same filter apply-template uses. The row is the checklist `FeatureAccessResolver` already reads. The backfill does not write `feature_default` again. It does not call `replaceOrgFeatureGrants`. Apply-template rewrites every key on the org to the stored template. This insert touches only the missing billing-name cell.

**Idempotent.** The unique key is `(org_id, role_key, feature_key)` (`UQ_org_feature_grant_org_role_feature` on `OrgFeatureGrant`). Insert only when that triple is absent. An existing row stays as it is, including `enabled = false` when an operator has already turned the cell off. A second run inserts nothing.

**Audited.** One `FEATURE_OVERRIDE_UPDATED` row, `resourceType` `feature_access`, the action `applyTemplate` already writes (`featureAccessInternalController.ts`). `details.mode` is `backfill-billing-customer-name`. Details also carry the feature key, `rowsInserted`, and `rowsSkipped`. No patient name, no patient id, and no secret. The actor is the signed-in operator, through `req.audit.log` and the principal. The inserts and that audit row share one transaction. If the audit write fails, the inserts roll back. A missing audit hook inserts nothing.

**Mark's go.** The backfill runs only after Mark says to run it. This slice does not contain the switch, the script, or the migration that would do it.

## Credential audit

Create, rotate, and reveal today write the row or the plaintext first, then audit only inside `if (req.audit)` (`externalCredentialController.ts` lines 598, 768, and 871). A missing hook skips the audit and still returns 201, 200, or the password. A thrown `log` happens after the save on create and rotate, so the change is already stored.

`requireAuditLog` belongs to QVR-84 ([PR 38](https://github.com/arrow-audiology/quiver/pull/38)). It lives at `apps/api/src/services/audit/requireAuditLog.ts`, throws `AuditUnavailableError` when `req.audit` or `req.audit.log` is missing, then awaits `log`. This card calls that function. It does not add the file, and it does not restate the cohort lock, the appointment-type PATCH, or the work queue. The build waits until PR 38 is on `master`. See [Deploy order](#deploy-order).

`AuditLogWriter.log` inserts through the data source (`AuditLogWriter.ts` lines 160–163), not through a caller's `EntityManager`. The credential transaction and the audit insert are separate statements. The order still fails closed:

**Create and rotate.** If `req.audit` or `req.audit.log` is missing, respond 500 and do not encrypt, save, or append a rotation. Otherwise open `dataSource.transaction`. The credential save and the rotation save use the `EntityManager` passed into that callback. They do not call `dataSource.getRepository`. After those saves, and still inside the callback, call `requireAuditLog` with the saved id. A thrown audit rejects the callback. TypeORM rolls the credential and rotation back. The handler responds 500, not 201 or 200. The transaction commits only after `log` resolves.

The AC3 fake holds manager saves in a pending list and applies them to the committed store only when the callback resolves. A thrown callback drops the pending list. A save through `dataSource.getRepository` writes the committed store immediately. The throwing-audit case reads that committed store. See the AC3 row.

**Reveal.** The row id is already known. `requireAuditLog` runs before `getExternalCredentialPassword` and before `res.json`. A missing hook or a thrown `log` does not decrypt and does not send a body. Success still sets `Cache-Control: no-store` and returns `{ username, password }`. That body is the reveal response, not the audit row.

A crash after a successful audit insert and before the credential commit can leave an audit row whose credential change never committed. The card's rule is the other direction: a failed audit does not leave a committed change or a revealed password.

Update (`EXTERNAL_CREDENTIAL_UPDATED`, line 682) and deactivate (`EXTERNAL_CREDENTIAL_DEACTIVATED`, line 932) keep today's `if (req.audit)`. They are outside this card. This card does not move decrypt into a service.

Audit actions stay `EXTERNAL_CREDENTIAL_CREATED`, `EXTERNAL_CREDENTIAL_ROTATED`, and `EXTERNAL_CREDENTIAL_REVEALED`. `resourceType` stays `external_credential`. `resourceId` stays the numeric primary key. `details` carries `slug`, `hostType`, `hostSlug`, and `label`. It does not carry `preview`, the password, the ciphertext, or `rawPayload`. `previewPassword` can include leading and trailing password characters (`passwordPreview.ts`). The rotation table and the API response still store the preview. Only the audit row loses it. `redactDetails` does not treat the key `preview` as sensitive, so the handler stops passing it. It does not rely on the redactor.

The actor is the principal passed to `log`. `AuditLogWriter` stores `actorUserId` from `homeUserId`, `actorOrgId` from the home org, `effectiveOrgId`, and `actingAsUserId` (identity §8). The handler does not put a name, a patient id, or a secret in `details`.

Failure HTTP status is 500 with problem type `/problems/internal-error`. The body has no password, ciphertext, or preview. No new problem type.

## Invariants

1. `canPhi` has no default on `patientSummaryRef` or `serializeInvoiceLineItem`. Omitting it does not type-check.
2. `showCustomerName` has no default. The visit serializer passes `false` and does not read the feature.
3. `canPhi === true` is unchanged on every caller, including patient `ehrId`, line description, capture raw payload, and payment description.
4. Without PHI access, the billing-name permission fills only the name fields that the billing DTO already has. Patient `ehrId` stays null (M2). Date of birth, address, phone, email, notes, measures, and `rawPayload` are not added.
5. Line `description`, adjustment `description`, payment `description`, and `refundReason` stay null when `canPhi` is false. The permission does not reveal them. CPT, amounts, invoice `ehrId`, and line `ehrId` stay as they are today.
6. The permission is not consulted on any route except invoice list, invoice detail, line-item list, payment list, and payment detail.
7. The route guards on those five routes do not change. No non-billing route loses `requirePhiAccess`.
8. Search `q` on invoices, line items, and payments still matches patient given name, family name, display name, and patient EHR id.
9. The checklist read uses `principal.orgId`. The controller does not read `X-Org-Context`.
10. Create, rotate, and reveal do not commit a credential change, and reveal does not return a password, unless `requireAuditLog` has resolved.
11. Audit `details` for those three actions contain no password, ciphertext, preview, or patient data.
12. Update and deactivate are unchanged.
13. No new sidebar item. No new API client method. This slice does not write `org_feature_grant`. B1 is a later change and runs only with Mark's go. No Terraform, IAM, or AWS write.
14. Fixtures are synthetic. No patient, practice, host, account id, ARN, or secret in tests or in the pull request body.

## Attack surface

| Surface | What stays true |
| --- | --- |
| Invoice, line-item, payment routes | Still `cdr.clinical-review.read` or `bullseye.viewer`. Still no `requirePhiAccess`. Wrong org stays 404. A user with neither PHI access nor the new key still receives a null name. A user with the key and without PHI access receives the name and a null patient `ehrId`. DOB, address, contact, and clinical fields stay off the JSON. |
| Search | Name and patient EHR id still match `q`. This card does not widen the filter and does not remove it. |
| Visits, patients, devices, measures | `requirePhiAccess` stays. The visit serializer passes `showCustomerName: false`. A granted billing-name key does not put a name on those responses. |
| Bullseye and financial ledger | Not callers of these helpers. The ledger already requires `requirePhiAccess`. This card does not change it. |
| Other demographic fields | Not added to billing DTOs. Staff and clinic names on a billing row stay as they are, because they are already returned without PHI access. |
| Credentials | Create, rotate, and reveal fail closed. The reveal body is unchanged on success. Audit details lose `preview`. Update and deactivate keep today's optional audit. Ciphertext stays in the column. The password is not logged. |
| Feature catalog | The new key does not phi-restrict, does not auto-grant `platform_admin`, and does not appear in the sidebar. Investors and support-service orgs do not receive it by default and do not gain a route. |
| QVR-81 order 4 | Does not change the JSON this card leaves. Its characterization copies the key list from the AC4 response. Its gate looks for an `it` whose title starts with `QVR-82-AC4` under `tests/integration/**/*.test.ts`. This card lands that test. It does not land QVR-81's gate file. |
| QVR-84 | Owns `requireAuditLog`, the cohort lock, and the appointment-type before-write audit. This card calls `requireAuditLog` after PR 38 is on `master`. It does not add that function. |

## Deploy order

1. [PR 38](https://github.com/arrow-audiology/quiver/pull/38) (QVR-84) merges to `master` first. This build depends on `requireAuditLog`. This card does not add that function.
2. This card's implementation pull request. The `feature_default` migration and the API ship together. Old code ignores a `feature_default` row whose key is not in its `FEATURE_KEYS`. New code without the migration leaves the template cell absent, so the key stays off. There is no second feature flag and no expand step.

No web release ahead of the API. The screens already show a name the API sends. The nav edit is in the same pull request so the `FeatureKey` map still type-checks.

No Terraform, no IAM change, and no rewrite of live grants. B1 is not in this deploy.

QVR-81 orders 1–12 stay behind this card's AC4 test on `master`, which is QVR-81's own gate. This plan does not sequence those orders. What order 8 should keep when it later extracts credentials is a note for that pull request, not a requirement of this one. See [Carry to PR 39](#carry-to-pr-39).

## Carry to PR 39

Not a requirement of this card. When QVR-81 order 8 extracts `externalCredentialController`, [PR 39](https://github.com/arrow-audiology/quiver/pull/39) should keep the order this card leaves: reveal calls `requireAuditLog` before decrypt, and create and rotate save through the transaction manager and roll back if that audit throws. Order 8 should not copy the remaining `if (req.audit)` skips on update and deactivate. This card does not do that extraction.

## Tests

QVR-80's rule: each criterion has a test that fails if the guard is removed. AC4 runs on CI MySQL (`QUIVER_INTEGRATION_DB=1`, database name containing `test` or `integration`) through the real router. Patients, orgs, and credentials in that file are synthetic (`Fixture Customer`, slug-shaped ids, `example.test` email). The patient EHR id and the invoice number are different strings so a null patient `ehrId` is not confused with a present invoice `ehrId`.

| Criterion | Tests in (today) | Tests out (implementation) | Fails if the guard is removed |
| --- | --- | --- | --- |
| QVR-82-AC1 | `patientSummaryRef.test.ts` calls `patientSummaryRef(patient, false)` and would still compile if the default `true` returned. `cdrInvoiceSerialize.test.ts` passes `canPhi` but does not reject an omitted argument. `pnpm test` does not run the type checker, so an unused `@ts-expect-error` stays green there. | `apps/api/src/controllers/__tests__/patientSummaryRef.test.ts`, title `QVR-82-AC1 omitted canPhi does not type-check`. `apps/api/src/controllers/__tests__/cdrInvoiceSerialize.test.ts`, title `QVR-82-AC1 omitted line canPhi does not type-check`. Each puts `@ts-expect-error` on a call that omits `canPhi`. The same files keep today's `toEqual` for `canPhi: true` and for `canPhi: false` with `showCustomerName: false`. Both files sit under `apps/api/src`, which `apps/api/tsconfig.json` includes. The CI check is the `pnpm typecheck` step in the `validate` job of `.github/workflows/ci-pr.yml` (`turbo run typecheck`, then `apps/api` `tsc --noEmit`). | Restoring `= true` makes `@ts-expect-error` unused. That step fails. `pnpm test` alone does not. |
| QVR-82-AC2 | `externalCredentialController.test.ts` expects `EXTERNAL_CREDENTIAL_CREATED`, `ROTATED`, and `REVEALED` when an audit object is passed. It does not assert the actor, the slug, or the absence of the secret. The create assertion is at line 265. | Same file, title `QVR-82-AC2 create, rotate, and reveal write an audit row`. For each action, `log` is called with that action, `resourceType: 'external_credential'`, the credential id, and `details.slug`. The second argument is the principal (`homeUserId` is the actor). `details` does not contain the password, the ciphertext, or the preview string. | Deleting the `requireAuditLog` call fails the assertion. |
| QVR-82-AC3 | No test deletes `req.audit` or makes `log` throw. The production `if (req.audit)` path would still return 201, 200, or the password. Today's fake `save` writes through immediately, so a thrown audit after that save would still leave the new row. | Same file, title `QVR-82-AC3 missing or throwing audit does not create, rotate, or reveal`. Missing `req.audit`, and separately a `log` that throws, for create, rotate, and reveal. Response is 500 `/problems/internal-error` with no password, ciphertext, or preview. Reveal does not call decrypt and the body is not the password. Create and rotate: `dataSource.transaction` hands the callback an `EntityManager`. That manager's `save` appends to a pending list. The committed store changes only when the callback resolves. A throw drops the pending list. The test reads the committed store: no new credential row, and the rotated ciphertext is still the old value. `dataSource.getRepository().save` writes the committed store at once. The handler's credential and rotation saves go through the manager. Removing the transaction wrapper, or saving on the data source, leaves the new row in the committed store and the test fails. | A missing-hook branch that continues fails. A save that skips the manager fails the committed-store assertion. |
| QVR-82-AC4 | No integration test. The unit redaction test expects a null name whenever `canPhi` is false, which is the behavior this card changes for a granted user. A banned-key list would still pass if a new field appeared on the patient object. | `tests/integration/cdr/qvr82BillingCustomerName.test.ts`, title `QVR-82-AC4 billing user without PHI sees the patient name`. Real MySQL. Synthetic practice, patient, invoice, line, and payment. Principal with `canAccessPhi: false` and an `org_feature_grant` row for `financial.billing.customer-name`, plus a route key so the five routes open. On invoice list, invoice detail, payment list, and payment detail, `Object.keys(patient).sort()` equals `['displayFullName', 'ehrId', 'familyName', 'givenName', 'slug']`. `displayFullName`, `givenName`, and `familyName` are the synthetic name. `ehrId` is null. On the line-item list, `Object.keys(patient).sort()` equals `['displayFullName', 'ehrId', 'slug']`. `displayFullName` is the synthetic name and `ehrId` is null. Invoice `ehrId` is still the invoice number. Line `description` is null. A new key on any of those five patient objects fails. A companion unit test in `packages/types` asserts the key is absent from `PHI_FEATURE_KEYS` and present on the grant cells only. | A null name fails. A key added to a patient object fails. Putting the feature on `PHI_FEATURE_KEYS` and consulting that decision fails AC4, because the name comes back null. |
| QVR-82-AC5 | The unit test that always nulls the name does not distinguish "no permission" from "no PHI". | Same integration file, title `QVR-82-AC5 name stays null without the billing-name permission`. Same fixture, second principal with the route key, `canAccessPhi: false`, and no grant row. The five responses have a null display name and a null patient `ehrId`. | Showing the name without the grant fails. |
| QVR-82-AC6 | `GET /api/cdr/visits` and `GET /api/cdr/patients/:slug` already return 403 from `requirePhiAccess` (`cdr.ts` lines 63–66). That 403 stays green if the visit serializer starts passing the billing-name flag. The route test is not the guard. | `apps/api/src/controllers/__tests__/cdrVisitSerialize.test.ts` (new if the file is absent), title `QVR-82-AC6 visit serializer ignores the billing-name permission`. `serializeVisitListItem` with `canPhi: false` returns a patient whose name fields are null. The helper passes `showCustomerName: false` and has no parameter for the feature. `apps/web/src/shells/buildFeatureNavGroups.test.ts` asserts a principal who holds only this key gains no sidebar title. The integration file may still record the existing 403. It does not carry AC6. | Passing `showCustomerName: true` from `serializeVisitListItem` fails the unit test. A new nav title for the key fails the nav test. |

The AC4 `it` title starts with `QVR-82-AC4` and the file lives under `tests/integration/`, which is the path QVR-81's gate scans. Do not put AC4 only in a unit file.

`packages/types` also asserts `buildPlatformAdminGrantRows` omits the key, investor and support-service defaults are off, and `accessFamilyForFeature` is `financial`. That test fails if a new role or org type is added to `defaultFeatureEnabled` outside the table.

## Docs

Update these sentences in the implementation pull request, then run `pnpm updocs`. All four are on the operator-docs manifest.

- `docs/clinical-data-repository-architecture.md`, the audit paragraph that says invoice and payment rows use `patientSummaryRef` when `canAccessPhi` is false. Say the name is present when the billing-name feature is granted, patient EHR id and other demographics stay off, and `canPhi` is required.
- `docs/external-credentials.md`, the sentence that puts `preview` in audit details. Create, rotate, and reveal audit rows name the actor, the action, and the credential slug. They do not carry the preview or the password. The rotation table still stores the preview.
- `docs/features-roles-and-shells.md`, one sentence: `financial.billing.customer-name` is a grant on the financial dashboard section, not a sidebar item, and it does not open a route by itself.
- `docs/persona-capabilities.md`, the finance and manager lines gain the key. Provider and PCC gain it only if Mark leaves them on the M3 default. The investor section says the key is off.

`docs/dev/access-control-audit.md` is a findings log. It is not edited.

## Out of scope

- QVR-81 layering, fingerprints, and the order-4 move of these controllers.
- QVR-84's `requireAuditLog`, lock, cohort recompute, and appointment-type PATCH. This card calls the function after PR 38 merges. It does not add the file.
- Removing patient columns from billing search.
- Revealing line description, payment description, raw payload, or patient EHR id to a user without PHI access.
- Update and deactivate audit.
- Financial ledger, Bullseye, and patient chart responses.
- The B1 backfill of `org_feature_grant`. It stays an open call for Mark and is not built here.
- A new screen, a new client method, Terraform, or an IAM change.
