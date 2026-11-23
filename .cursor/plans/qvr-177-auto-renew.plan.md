---
name: QVR-177 auto-renew
overview: "A stored auto-renew bit reads back as false, and the next save can clear it. Declare the three tinyint flags as boolean, coerce 1 and 0 in the read mappers, compare before patch, and add a sortable Auto-renew column on the contracts list. The same pull request carries this approach and the implementation."
todos:
  - id: stored-boolean
    content: Add storedBoolean and use it in the contract, equipment, and location read mappers
    status: pending
  - id: entities
    content: Declare autoRenew, isSpare, and hasMortgage as type boolean, and confirm schema:log emits no ALTER
    status: pending
  - id: patch-compare
    content: Compare the stored boolean before writing those three fields, and record from/to in the patch audit
    status: pending
  - id: mortgage-form
    content: Treat a stored 1 as checked on the location form without changing the owned-null save
    status: pending
  - id: list-column
    content: Add the sortable Auto-renew column and a client-side Yes filter on VendorContractList
    status: pending
  - id: tests
    content: Add mapper tests for numeric 1, MySQL round-trips, the notice wording, and the list column
    status: pending
  - id: docs
    content: Add the operator sentence and run pnpm updocs
    status: pending
isProject: false
---

# QVR-177: Auto-renew stays saved on contracts

This file records the approach. The same pull request carries the implementation after it. Update this file only to fold a review note.

Base: master `b9b1bdc7` (`b9b1bdc7e00f76cf142907a9ced1886b09a971d5`). Card: [QVR-177](https://linear.app/arrow-audiology/issue/QVR-177/auto-renew-doesnt-stay-saved-on-contracts). Card `updatedAt`: `2026-11-23T15:07:31.616Z`. Status when this plan was written: Specifying Requirements. This plan does not move the card.

The spec was verified at `a00a852f`, which is an ancestor of this master. The lines cited below were re-read on `b9b1bdc7`. They still match. Research brief: `docs/research/QVR-177.md` (PR 149). Do not merge that pull request.

No PHI, hostnames, account ids, or secrets in this plan or in the tests it names. Fixtures use made-up names.

## Questions

None. The card already records Mark's rulings and the LeBron calls. This plan does not reopen them.

- No silent backfill. Rows already saved as `0` stay `0`.
- `Equipment.isSpare` is in scope.
- The contracts list gets a sortable **Auto-renew** column showing Yes or blank, plus a client-side filter. No new server query parameter.
- `Location.hasMortgage` is in scope as the same class of bug. Coerce `1` to `true`, `0` to `false`, and keep `null` as `null`. An owned location whose stored value is already `null` still opens unchecked and saves `false`. That stays out.
- QVR-200 builds after this card. This card does not add Next rent step.
- [PR 171](https://github.com/arrow-audiology/quiver/pull/171) (QVR-181) does not have to merge first. It is not a blocker on the card.

## Left to a human

1. Mark moves the card. This plan was written while the card was still in Specifying Requirements. Ready to Plan and Build Plan Approved stay his gates.
2. After the fix is in the environment the reporter uses, a person opens that practice's contracts list, uses the Auto-renew column and filter, and re-ticks any contract that was cleared. Re-ticks go through the normal patch. There is no script, no backfill, and no practice name in code.
3. During implementation, run `schema:log` as described under AC8 and say in the pull request whether it printed an `ALTER`. Do not commit a migration either way.

## What is wrong

A checked Auto-renew box is stored. The next list or get returns `false`, so Edit opens unchecked. A later save of that unchecked box writes `false`.

`VendorContract.autoRenew` is `type: 'tinyint', width: 1` (`apps/api/src/entities/VendorContract.ts:72-73`). TypeORM 0.3.28 coerces to a boolean only when the decorator type is boolean. The mapper then does `row.autoRenew === true` (`apps/api/src/services/iwmsReads/vendorContracts.ts:98`), so a stored `1` becomes JSON `false`. The patch already compares (`apps/api/src/controllers/vendorContractController.ts:773-776`), but `false !== 1` is true, so the next save clears the bit.

`Equipment.isSpare` is the same read (`apps/api/src/entities/Equipment.ts:66-67`, `apps/api/src/services/iwmsReads/equipment.ts:90`). Its patch assigns whenever the key is present, with no comparison (`apps/api/src/controllers/equipmentController.ts:489-491`).

`Location.hasMortgage` is nullable tinyint (`apps/api/src/entities/Location.ts:100-101`) and is passed through raw (`apps/api/src/services/iwmsReads/locations.ts:106`). The location form treats anything other than boolean `true` as unchecked (`apps/web/src/components/locations/LocationForm.tsx:192`) and an owned location then saves `false` (`LocationForm.tsx:489`). The patch writes whenever the key is present (`apps/api/src/controllers/locationController.ts:564-566`).

`LocationHours.isClosed` and `OrgEhrConnection.autoSyncEnabled` already coerce with `Boolean()`. They stay as they are.

The facilities notice already says "Auto-renew — cancel before notice deadline" when `c.autoRenew` is true (`apps/web/src/components/operational/opsSignals.ts:398-400`). `noticeDeadline` still requires `endDate` and `cancellationNoticeDays` (`opsSignals.ts:157-168`). A contract with auto-renew on and no notice days has no deadline. Do not invent one.

## Decisions

### D1. One coercion helper

Add `storedBoolean` in `apps/api/src/services/iwmsReads/storedBoolean.ts`.

```ts
export function storedBoolean(value: boolean | number | null | undefined): boolean | null {
  if (value == null) return null
  return value === true || value === 1
}
```

`1` and `true` become `true`. `0` and `false` become `false`. `null` and `undefined` stay `null`. Any other number becomes `false`. Do not use `Boolean()`. `Boolean(null)` is `false` and would erase an unknown mortgage.

The three mappers call it:

- `autoRenew: storedBoolean(row.autoRenew) ?? false`
- `isSpare: storedBoolean(e.isSpare) ?? false`
- `hasMortgage: storedBoolean(l.hasMortgage)`

`?? false` is only for the two non-null columns. Mortgage keeps `null`.

The helper lives in the read service so the rule is callable without HTTP (R3.4, R10.6). The three controllers already own their patch blocks. Do not extract those controllers in this change. R3.2 is aspirational here (CRAFT-009); these controllers already touch TypeORM, and pulling persistence out is a different card.

### D2. Entity declaration

Change only these three decorators to `type: 'boolean'`, matching `Org.isHipaaCe` (`apps/api/src/entities/Org.ts:29-30`):

- `VendorContract.autoRenew`: `type: 'boolean', default: false, name: 'auto_renew'`. Drop `width`.
- `Equipment.isSpare`: `type: 'boolean', default: false, name: 'is_spare'`. Drop `width`.
- `Location.hasMortgage`: `type: 'boolean', nullable: true, name: 'has_mortgage'`. Drop `width`. It stays nullable.

`synchronize` stays `false` (`apps/api/src/db/data-source.ts:287`). The physical columns are already `tinyint(1)`. TypeORM's MySQL driver maps `boolean` onto `tinyint`, so this declaration should not emit DDL. Confirm with `schema:log` (AC8). Do not add a migration file. Do not add a `migration:generate` script. The latest migration on this master is `1745645100136-NoahEsParseRejections.ts`.

### D3. Compare before write, then record the booleans

On patch, normalize the loaded value with `storedBoolean` before comparing. Assign and audit only when the request value differs from that normalized value.

Contract (`vendorContractController.ts:773-776`): keep the `v.autoRenew != null` guard. Compare against `storedBoolean(existing.autoRenew) ?? false`. A request `true` against a loaded `1` is not a change, so the column is not rewritten and `autoRenew` is not appended to `changed`.

Equipment (`equipmentController.ts:489-491`): same comparison. Today this block assigns whenever `isSpare` is present.

Location (`locationController.ts:564-566`): if the key is absent, leave the column alone, including `null`. If the key is present, compare `v.hasMortgage ?? null` with `storedBoolean(l.hasMortgage)`. Assign only on a difference.

When one of these three fields does change, add it to the existing `changed` name list and add a sibling `flagChanges` object on the same audit `details`. `changed` stays a list of field names. `flagChanges` holds only the flag that changed:

- `autoRenew: { from: boolean, to: boolean }` on `VENDOR_CONTRACT_UPDATED`
- `isSpare: { from: boolean, to: boolean }` on `EQUIPMENT_UPDATED`
- `hasMortgage: { from: boolean | null, to: boolean | null }` on `LOCATION_UPDATED`

`from` is the normalized stored value. `to` is the request value. Omit `flagChanges` when that flag did not change. A notes-only contract patch still audits `changed: ['notes']` and has no `flagChanges`. Do not put account numbers, notes, or any other field value in `details`. Identity §8.2 already redacts secret keys; these booleans are not secrets. No new audit action name.

Create paths stay as they are (`autoRenew: v.autoRenew ?? false`, `isSpare: v.isSpare ?? false`, `hasMortgage: v.hasMortgage ?? null`). Create audit details do not gain `flagChanges`.

### D4. Location form

`fromLocation` at `LocationForm.tsx:192` currently sets `hasMortgage: loc.hasMortgage === true`. A numeric `1` is unchecked. Add `mortgageChecked` in that file:

```ts
export function mortgageChecked(value: boolean | number | null | undefined): boolean {
  return value === true || value === 1
}
```

Use it for the initial checkbox value. `LocationResponse.hasMortgage` is `boolean | null` (`packages/types/src/api/locations.ts:52`). The wider parameter lets a test pass `1` without changing the response type.

Leave line 489 as it is: an owned location saves the form boolean, and any other tenure saves `null`. After the initializer treats `1` as checked, an owned save keeps the mortgage. A stored `null` still initializes unchecked, and an owned save of that unchecked box still writes `false`. Do not make the checkbox tri-state.

No change to `VendorContractForm` or `EquipmentForm`. Both copy the API boolean (`VendorContractForm.tsx:131`, `EquipmentForm.tsx:122`). Once get returns `true`, Edit opens checked.

### D5. Contracts list

`VendorContractList` columns on this master are type, vendor, owner (hidden in some views), scope, status, active, and actions (`VendorContractList.tsx:86-212`). Insert **Auto-renew** immediately after Vendor, before the owner block.

- Column id `autoRenew`. Header "Auto-renew". `meta.label` "Auto-renew".
- Cell text is `Yes` when `c.autoRenew` is true, and an empty string otherwise. Not "No", not an em dash, not a badge.
- `accessorFn` returns that same `Yes` or `''` so the existing `DataTableColumnHeader` sort works. Do not set `enableSorting: false`.

The agreed order with QVR-181 and QVR-200 is Type, Description, Vendor, End date, Renewal date, Auto-renew, Next rent step, Owner, Scope, Status, Active, Actions. Description, End date, Renewal date, and Next rent step are not on this master. This card adds only Auto-renew. A short comment on the column says it sits after Renewal date once that column exists. Do not add the other columns here.

Add a client-side filter in the existing toolbar, beside Load deactivated (`VendorContractList.tsx:234-244`). Label it "Auto-renew". Options are "All" and "Yes". "Yes" keeps rows whose `autoRenew` is true. "All" keeps the rows the context filter already produced. Apply it in the `rows` memo (`VendorContractList.tsx:79-84`). No new argument to `useVendorContractsList`. No new field on `VendorContractListQuery` in `packages/api-client/src/vendorContracts.ts`. The same component covers the contracts page and the embedded tables, so they all get the column and the filter.

Loading, empty, and error already exist on this list (`VendorContractList.tsx:217-220` and the `EmptyState` at `:278`). A filter that matches nothing uses that empty state. Do not add a second empty state.

### D6. Notice wording

Do not change `opsSignals.ts`. Restoring boolean `true` on the contract read is what makes the existing branch run. Extend the unit test so it asserts the detail string. That test feeds `autoRenew: true` directly, so it does not prove the API. The MySQL get in AC1 is what proves a stored `1` can reach this panel.

### D7. What does not change

- `@quiver/types` response fields stay `boolean` / `boolean | null`. No new slug. No new feature key.
- `packages/api-client` has no new method. The list, get, and update methods the UI already imports keep their paths. The UI change is the column and filter on data those methods already return.
- Routes and guards stay `requireFeature` on the existing keys: `operational.facilities.manage` for contracts (`apps/api/src/routes/vendorContracts.ts:9`), `operational.equipment.manage` for equipment, and the existing location read/write keys. No `requirePhiAccess`. These flags are operational. No new denial test: the guard did not move.
- Agent tools `list_iwms_records` and `get_iwms_record` (`apps/api/src/mcp/tools.ts:147-162`) call those same routes. No MCP copy or redaction change. AC6 is the HTTP get, not a tool test that stubs the body.
- No backfill. No change to `isClosed` or `autoSyncEnabled`. No spare column on the equipment table. No tri-state mortgage. No server-side `autoRenew` query parameter.

### Raw reads

Blackhat's plan review asked the build to search for raw SQL or `getRawMany` reads of `auto_renew`, `is_spare`, and `has_mortgage`. Those names appear on the three entity decorators, the migrations that created the columns, and a tenure comment. No query reads them with raw SQL. Import services assign the entity fields from the spreadsheet boolean, which is already a boolean before save.

### D8. In-flight overlap

Branch the implementation from this master, not from `galen/qvr-179` and not from `galen/qvr-181`.

PR 171 adds Description, End date, Renewal date, a document count, and a detail sheet in `VendorContractList.tsx`, `vendorContracts.ts`, `vendorContractController.ts`, the contract mapper test, `opsSignals.test.ts`, and `docs/iwms-operations-and-portfolio-scoping.md`. QVR-179 also edits the contract list, mapper, controller, form, notice file, and that same doc. Expect a conflict in those files. On rebase, Auto-renew stays after Renewal date if that column is present, and otherwise stays after Vendor. Do not take document-count or catalog-type edits from those branches into this change.

## Tests

R10.1: the numeric-`1` mapper tests and the MySQL get are red on this master. A test that only passes boolean `true` into the mapper stays green today and does not count.

### Mapper unit tests (AC3)

In `apps/api/src/services/iwmsReads/__tests__/vendorContracts.test.ts`, the fixture at line 35 uses `autoRenew: false` and never asserts the flag. Add a row with `autoRenew: 1` and expect the list or get JSON `autoRenew` to be `true`. Add `0` and expect `false`.

Do the same for `isSpare` in `apps/api/src/services/iwmsReads/__tests__/equipment.test.ts` (fixture at line 36).

For locations, call `locationToResponse` (or the list/get path) with `hasMortgage` of `1`, `0`, and `null`. Expect `true`, `false`, and `null`. `null` must not become `false`.

A direct `storedBoolean` test may sit beside those. It does not replace them.

### MySQL round-trip (AC1, AC2, AC4, AC6, AC9)

One new file, `apps/api/src/__tests__/iwms/storedFlags.api.integration.test.ts`. Skip unless `QUIVER_INTEGRATION_DB === '1'`, same as `apps/api/src/__tests__/locations/locations.api.integration.test.ts:16-17`. Copy that file's app, principal, and `OrgFeatureGrant` setup. Grant `operational.facilities.manage` for contracts, `operational.equipment.manage` for equipment, and `org-admin.locations.manage` for locations, on `practice_manager`, as the existing suites do.

Create through the HTTP API. Assert the **GET**, not the create response. Create returns the in-memory entity, so `hasMortgage: true` on the create body already passes at `locations.api.integration.test.ts:130` without a reload.

Contract, with a vendor row and `contractType: 'rent'`, `autoRenew: true`:

1. GET returns `autoRenew: true` with a boolean, not `1`.
2. PATCH another field only, for example `notes` set to a short fake sentence. GET still returns `autoRenew: true`. The `VENDOR_CONTRACT_UPDATED` row for that patch (`AuditLog`, looked up the way `orgRelationships.api.integration.test.ts:182-186` does) has `notes` in `details.changed`, does not have `autoRenew` there, and has no `details.flagChanges`.
3. PATCH `autoRenew: false`. GET returns `false`. That audit's `details.flagChanges.autoRenew` is `{ from: true, to: false }`. `details` does not contain the notes text or an account number.

Equipment: POST `{ category: 'business', equipmentType: 'pc', isSpare: true }`. GET returns `isSpare: true`. PATCH `notes` only. GET still returns `true`, and `isSpare` is not in that patch's `changed`. PATCH `isSpare: false` and expect `flagChanges.isSpare` of `{ from: true, to: false }`.

Location: POST a location with `tenure: 'owned'` and no `hasMortgage`. GET returns `hasMortgage: null`. PATCH `name` only. GET still returns `null`, and `hasMortgage` is not in `changed`. A second location created with `hasMortgage: true` GETs `true`. PATCH `hasMortgage: false` and expect `flagChanges.hasMortgage` of `{ from: true, to: false }`.

AC6 is this contract GET. The agent read tool returns that same JSON.

### Web (AC5)

New `apps/web/src/__tests__/operational/VendorContractList.test.tsx`, following `OperationalLocationList.test.tsx` (MSW and `renderWithProviders`). Stub the contract list with two fake rows, one `autoRenew: true` and one `false`, plus the vendor, location, and session requests the list already makes. Assert the Auto-renew header, the text Yes on the true row, and no Yes on the false row. Choose the Yes filter and assert the false row is gone.

Click Edit on the true row. The checkbox `#vc-auto-renew` is checked (`VendorContractForm.tsx:626-627`). Stub any extra GETs the form issues with empty lists. This locks the form copy. It is green today if the row is already boolean `true`. The red test for a stored `1` is the API get, not this render.

`mortgageChecked`: `1` is true, `0` is false, `null` is false, `true` is true. That is the form initializer only. Do not assert that an owned `null` stays `null` on save.

### Notice (AC7)

In `apps/web/src/__tests__/operational/opsSignals.test.ts`, the test at line 264 already passes `autoRenew: true` and `cancellationNoticeDays: 90`. Assert the notice item's `detail` is `Auto-renew — cancel before notice deadline`. Add a sibling with `autoRenew: false` and the same notice days, and expect `Cancellation notice deadline`. Add one with `autoRenew: true` and `cancellationNoticeDays: null`, and expect no notice item. Do not change `noticeDeadline`.

## Operator doc

One sentence on `docs/iwms-operations-and-portfolio-scoping.md`, in section 4, after the attention-signals sentence at line 183. The contracts list has a sortable Auto-renew column that shows Yes or is blank, and the list can be limited to those contracts. A facilities attention notice can be the auto-renew cancellation deadline.

That page is in the operator-docs manifest (`apps/api/src/operatorDocs/manifest.ts:65-67`). Run `pnpm updocs` so `apps/api/content/operator-docs/iwms-operations-and-portfolio-scoping.md` matches. The sentence does not link outside the operator-docs set.

## AC8

From `apps/api`, after the entity edit is compiled into `dist`, run TypeORM `schema:log` against the local dev database with `-d dist/db/data-source.js`. There is no `migration:generate` script (`apps/api/package.json` has `migration:run` and `migration:revert` only). `schema:log` prints pending SQL and does not write a file.

Expected: no `ALTER` for `vendor_contract.auto_renew`, `equipment.is_spare`, or `location.has_mortgage`. If an `ALTER` appears, stop. Do not commit it and do not turn `synchronize` on. Say the result in the pull request. Do not put a host, account id, or connection string in the pull request or on the card.

## Done bar

| Bar | This change |
| --- | --- |
| `@quiver/types` | No new public handle. `autoRenew`, `isSpare`, and `hasMortgage` are already booleans on the response types. |
| Route and guard | Existing routes. Guards unchanged. |
| `packages/api-client` | No new method and no new query parameter. The UI already imports list, get, and update. |
| UI | Column, filter, and the mortgage initializer. Loading, empty, and error stay the ones the list has. |
| Docs | The sentence above, then `pnpm updocs`. |
| PHI audit | Patch audits gain `flagChanges` with the old and new boolean only. No PHI in `details`. |
| Test that fails without this | Mapper numeric `1` and the MySQL GET. The notes-only patch is the negative case. |
