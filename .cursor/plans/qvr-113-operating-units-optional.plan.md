# QVR-113 Operating units: neutral and optional, no "Needs operating unit" warnings

Plan only. This pull request adds this file and nothing else. The implementation pull request builds what this file says and does not edit or delete it.

Checked against master `22c57f3273397278b21fb4707904583c1285db98` (merge of pull request #66). Line cites were read on that commit. There is no `docs/research/QVR-113.md` and no earlier QVR-113 plan on this commit. The spec is the card copy with `updatedAt` `2026-10-29T15:59:59.181Z`. If a research brief or a merged plan appears and disagrees with this file, stop and ask. Do not pick one silently.

No official clinical reference data is involved. No PHI.

## Open questions

None blocking.

**Question 1 (non-blocking).** The practice-group help still says a site "does not have a unit yet" (`apps/web/src/components/operational/OperatingUnitsHelpDialog.tsx:109-112` at `22c57f32`). The practice-group and portfolio subtitles (`operatingUnitHelp.ts:17-20`) do not say a location needs a unit. The card names only the practice variant (`OperatingUnitsHelpDialog` requirement 2, `OPERATING_UNIT_LIST_SUBTITLE.practice`). This plan leaves the practice-group and portfolio strings unchanged. If that "yet" should go before build, say so. Otherwise the implementation leaves it.

## Left to a human

The card copy has no step that starts with "Human step:". None are skipped.

Merging this pull request, and merging the later implementation pull request, stays with the designated Human Developer. This plan does not merge, approve, or tag.

## Decision ledger

| Id | Decision | Where it is locked |
| --- | --- | --- |
| D1 | Delete the unassigned-location warning. `buildOpsSignals` no longer emits `gap:operating-unit:*`. `formatGroupedTitle` loses the `Needs operating unit` case. A null `operatingUnitSlug` does not change `worst`. | Card requirement 1. `opsSignals.ts:225-226` and `:456-472`. |
| D2 | Drop `'locations'` from `AttentionSection`. Drop it from the two `focusSection` maps and from the location-detail branch. The Locations section refs stay; they still mount the section. | Card requirement 1 (F4). `opsSignals.ts:29`. `practices/[slug].tsx:95-103` and `:163`. `operating-units/[slug].tsx:134-142` and `:245`. `locations/[slug].tsx:92-109`. |
| D3 | One practice string, used as both the list subtitle and the empty-state description. No second empty-state sentence. Empty-state title is `No operating units`. | Card requirements 2 and 3 (F6). `operatingUnitHelp.ts:16`. `OperationalOperatingUnitsList.tsx:101-107`. |
| D4 | Practice help, deactivate dialog, org-wizard note, and the five scenario lines use the copy in [Copy](#copy). Practice-group and portfolio help stay (Question 1). | Card requirement 2. |
| D5 | `LocationForm` reads scope once, with `useSessionQuery()`. Granted units stay the existing `useOperatingUnitsList({})` result, already filtered to leaf units of the chosen practice. Do not also filter by `principal.operatingUnitSlugs`. | Round 2 fold-in. `AppointmentTypeMappingAdmin.tsx:65-71`. `LocationForm.tsx:254` and `:356-364`. `operatingUnitController.ts:199-206`. |
| D6 | Only `nonclinicalScopeKind === 'units'` makes the field required. `'unrestricted'`, `'none'`, and a loaded payload that omits the field are the optional field. | Card requirement 4. `packages/types/src/api/session.ts:55-60`. `packages/types/src/nonclinicalScopes.ts:39`. |
| D7 | While the session query is loading, is in error, or resolved without a principal, the field does not offer `Unassigned` and submit does not run. A missing field on a loaded principal is D6, not this row. | Fail closed. Attack surface. The card's "unset" is the omitted field (`session.ts:58`), not a failed read. |
| D8 | While the operating-units query is loading or in error, a unit-scoped submit does not run. The empty-grant sentence appears only after a successful load whose leaf list for the chosen practice is empty. | Round 2 fold-in. Attack surface. |
| D9 | One render site: the lower metadata grid, on create and edit, inside the existing `blockCreate` fragment. Remove the create-only render above Name. No branch on how many units the practice has. | Card requirement 4 (F7). `LocationForm.tsx:590` and `:949`. |
| D10 | The two-user rule lives in a new module. `LocationForm` calls it. `@quiver/types` location schemas stay optional. The server checks stay byte-for-byte. | Card requirement 4 and guardrails (B1-113, BH113-1). `locationController.ts:528-537` and `:731-741`. `locations.ts` schema `operatingUnitSlug` at `:142`, `:187`, `:247`. |
| D11 | A unit-scoped submit is refused unless the chosen slug is one of `operatingUnitsForPractice`. Empty, and a stored slug that is not in that list, both refuse. Opening the form does not clear a stored slug. | Round 2 fold-in. `LocationForm.tsx:385-396` clears only on create today. |
| D12 | No feature flag. A flag that kept the warning would keep the bug. Other attention signals stay. | Not a new capability. `FEAT-50` §8a does not apply. |
| D13 | No migration, no backfill, no API or client-method change. Operator docs change in the three source files, then `pnpm updocs`. Do not hand-edit `apps/api/content/operator-docs/`. | Card requirement 5. Guardrails. |
| D14 | Rollups, equipment unit checks, grant deletion on deactivate, and the staff plan file stay untouched. | Guardrails (F8). `financialRollup.ts:239-241` and `:294-308`. `vcpPlannerBreakoutService.ts:284-286` and `:337-350`. `equipmentController.ts:383` and `:579`. `operatingUnitController.ts:545`. `.cursor/plans/staff_and_employment_module_a2d533fd.plan.md:512`. |
| D15 | `NonclinicalAccessFields.tsx:111` is the member-admin follow-up Blackhat recorded for Mark (BH113-N1). This card does not edit it. | Blackhat note, out of scope. |

## What changes

### Attention signal

`apps/web/src/components/operational/opsSignals.ts` is 588 lines. This change only deletes.

- Remove the loop at `:456-472` and the comment above it.
- Remove the `case 'Needs operating unit'` arm at `:225-226`.
- Change `AttentionSection` at `:29` to `'contracts' | 'licenses' | 'equipment'`.

`kind: 'gap'` stays. Rent, insurance, and license gaps still use it (`:497-534`).

`worst` is still `worstSeverity(attention)` (`:559`). With the loop gone, an unscoped input whose only facts are active unassigned locations produces `attention: []` and `worst: null`. Coverage gaps still run only when `practiceSlug` or `locationSlug` is set (`:474-478`), so a practice-scoped view with no license and no insurance still warns for those. That is not the operating-unit warning. The green state in the acceptance criteria is the unscoped input named in the test row.

### Focus maps

After `'locations'` leaves the union, these three sites stop compiling until the arms go:

- `apps/web/src/routes/operational/practices/[slug].tsx:95-103`. Delete the `locations` map entry. Keep `locationsSectionRef` (`:90` and `:163`).
- `apps/web/src/routes/operational/operating-units/[slug].tsx:134-142`. Same. Keep `locationsSectionRef` (`:129` and `:245`).
- `apps/web/src/routes/operational/locations/[slug].tsx:92-109`. Delete the `section === 'locations'` branch and the `Exclude<AttentionSection, 'locations'>`. The map is `contracts`, `licenses`, and `equipment`.

No other file switches on `AttentionSection`.

### List, help, deactivate, wizard

| File | Change |
| --- | --- |
| `operatingUnitHelp.ts:16` | Replace the practice subtitle with the D3 sentence. Leave `:17-20`. |
| `OperationalOperatingUnitsList.tsx:102` | Title `No operating units`. Description stays `OPERATING_UNIT_LIST_SUBTITLE[variant]` (`:103-107`). The Add button at `:81-83` stays. The empty state does not mention it. |
| `OperatingUnitsHelpDialog.tsx:128-137` | Replace the three practice paragraphs. Leave the practice-group and portfolio branches. |
| `DeactivateOperatingUnitDialog.tsx:49-55` | Replace one sentence. The sentences around it stay. |
| `OperatingUnitForm.tsx:155` | Practice (non-group) description becomes the D4 sentence. The practice-group description at `:154` stays. |
| `orgCreationScenarios.ts:81, 133, 154, 176, 181` | Replace with the [Copy](#copy) lines. Type declarations at `:16, 54, 75, 96, 101` stay. |
| `OrgCreateWizard.tsx:896-898` | Replace the practice-group note. |

`OPERATING_UNIT_LIST_SUBTITLE` is also the page subtitle at `apps/web/src/routes/operational/operating-units.tsx:39` and `apps/web/src/routes/admin/orgs/[slug]/operating-units.tsx:41`. Changing the constant updates both. Do not add a second string there.

### Location form

`LocationForm.tsx` is 1221 lines, and `onSubmit` (`:416`) is already past 60 lines. Do not add the branch inline.

New file `apps/web/src/components/locations/LocationOperatingUnitField.tsx`. It owns the label, the options, the helper, and `refuseLocationSubmitWithoutUnit`. The file stays under 300 lines. Each function stays at or under 60. `LocationForm` keeps `useOperatingUnitsList` (`:254`), the leaf filter (`:356-364`), and one `useSessionQuery()` call. It passes the kind, the session status, the leaf list, the list-query status, and whether a practice is selected.

Render:

- Delete `{blockCreate ? null : !isEdit ? operatingUnitField : null}` at `:590`.
- At `:949`, replace `{isEdit ? operatingUnitField : null}` with the field, still inside the `blockCreate` fragment that already hides Name and address (`:591`). `blockCreate` is "no practice to attach to", not a unit-count check.

`refuseLocationSubmitWithoutUnit` runs at the top of `onSubmit`, before the create mutation and before the update mutation. It returns without calling the API when:

- the session is not a loaded principal (D7), or
- the kind is `'units'` and the units query is not a successful list (D8), or
- the kind is `'units'` and the trimmed slug is not in `operatingUnitsForPractice` (D11).

The visible error on the field is the helper sentence for that case. `@quiver/types` `locationFormSchema` stays as it is (`packages/types/src/schemas/locations.ts:247`), so Zod will not grow a second copy of this rule.

Optional field (D6), practice selected, list may be empty:

- Label `Operating unit (optional)`.
- `Unassigned` is an option and is the default (`LocationForm.tsx:538` and `:546` today).
- Helper `Optional. Leave unassigned unless this practice uses operating units.`

Required field:

- Label `Operating unit`. The text `(optional)` is absent.
- No `Unassigned` option. Placeholder is `Select an operating unit`, not `Unassigned`.
- Options are `operatingUnitsForPractice` only (leaf units of the chosen practice from the granted list).
- Helper when the list has rows: `Choose one of your operating units.`
- Helper when the practice is selected, the load succeeded, and the leaf list is empty: `No operating units are available for you in this practice. A practice administrator can grant you access to one.`
- Helper when the practice is not selected: the existing sentence `Select a practice before assigning an operating unit.` (`:556`).
- Helper while the units query is loading: `Loading operating units.`
- Helper when the units query failed: `Could not load operating units. Reload and try again.`

The create-time effect that clears a slug no longer in the leaf list (`:391-396`) stays. It does not run on edit.

### Docs

Edit the sources only. Then run `pnpm updocs` from the repo root (`pnpm --filter @quiver/api docs:sync`). The three copies under `apps/api/content/operator-docs/` are byte-identical to the sources today, including the lines below. After the sync they match the edited sources. Do not edit the copies by hand.

Leave `docs/iwms-operations-and-portfolio-scoping.md:126`. "Unattributed" there is the rollup bucket (leaf units plus locations with no unit), not the attention signal. The acceptance search does not name that word.

| Source | Edit |
| --- | --- |
| `docs/iwms-operations-and-portfolio-scoping.md:136` | Replace the "Needs assignment" paragraph. See [Copy](#copy). |
| `:140` | Replace `Unattributed / needs-assignment locations` with `unassigned locations`. Keep the later sentence that unassigned locations are excluded from a units grant and covered by Entire practice. |
| `:183` | Delete `, and **needs assignment** for locations with no operating unit (including harvest-created locations)`. The license, contract, notice, calibration, warranty, and coverage-gap list stays. |
| `:203` | Field order becomes Practice (Owner), then Name, address, and the rest, with Operating unit in the lower section. Optional for unrestricted users. Required for unit-scoped users. |
| `docs/identity-and-auth-operations.md:546` | Replace `Unattributed / needs-assignment locations` with `unassigned locations`. The rest of the cell stays. |
| `docs/vcp-planner-data-and-attribution.md:225` | Replace the paragraph. See [Copy](#copy). |
| `:236` | The operating-unit "Reconciles to practice?" cell becomes `Yes, when every location has an operating unit and Unattributed is empty (or after adding Unattributed)`. |

Acceptance search, case-insensitive, must print nothing:

`rg -i -n 'needs-assignment|needs assignment|needs operating unit' docs apps/api/content/operator-docs`

## Copy

Practice subtitle (`operatingUnitHelp.ts`), one string:

`Optional groups of locations within a practice, for example a region or brand. Locations do not need one.`

Practice help (`OperatingUnitsHelpDialog`, three paragraphs):

1. `An operating unit is an optional group of locations inside this clinic, for example a region or brand. A practice does not need one, whether it has one location or many.`
2. `A location belongs to at most one unit. That keeps totals from double-counting.`
3. `Locations can stay unassigned. That is a complete state.`

The words `Needs operating unit` do not appear.

Deactivate dialog, the replaced sentence only:

`Member locations are unassigned and remain active in the practice without an operating unit. People whose non-clinical access is limited to this unit lose access to these locations until they're given access again.`

Practice unit dialog description (`OperatingUnitForm.tsx:155`):

`An optional group of locations within this practice.`

Scenario lines, full replacement of each cited string:

- `:81` `Each EHR instance is its own practice. If you use operating units, each one belongs to a single member practice and cannot span two EHRs.`
- `:133` `Slices inside one practice can use operating units (exclusive, and can grant access) or location tags (overlapping filters). Neither is required. Do not create a child Network for region or brand.`
- `:154` `If you use operating units, each one belongs to a single member practice and cannot span two EHR practices. "Riverton on Suno and CounselEAR" is two units (or use location tags for a filter only). Group owners on the Network see every member's units.`
- `:176` `Region, brand, or prior-ownership slices inside one practice can use operating units or location tags. Operating units are optional.`
- `:181` `You only need region, brand, or prior-ownership slices inside one practice. Create the practice (or practice group). Operating units (exclusive, and can grant access) and location tags (overlapping filters) are both optional. Do not add Holding children for that.`

None of those five strings, and not the wizard note, contain `create operating units`.

Wizard note (`OrgCreateWizard.tsx:896-898`):

`If you use operating units, each one belongs to a single member practice. A unit cannot span two EHRs.`

`docs/iwms-operations-and-portfolio-scoping.md:136`, the paragraph:

> **Operating units are optional.** CDR harvest can create Location rows from EHR clinics automatically. Harvest-created locations arrive with no operating unit. That is a normal state for a practice with one location or many. Quiver does not default a unit. **Deactivating a leaf unit** clears `location.operating_unit_id` for its members, drops that leaf from any group-unit membership, unbinds VCP plan units that targeted it, and nulls the unit's `code`. **Deactivating a group unit** soft-deletes it, clears grants and plan binds, and deletes join rows. It does **not** clear `location.operating_unit_id` on member sites. Deactivating a location tag removes its assignments.

`docs/vcp-planner-data-and-attribution.md:225`, the paragraph:

`Separately, a real location may have no operating unit (common for harvest-created sites). Those sites still contribute to practice and location-scoped views. They do not appear in an operating-unit rollup.`

`docs/iwms-operations-and-portfolio-scoping.md:203`, the field-order sentence:

`**Location create field order:** Practice (Owner), then Name, address, and the rest, with Operating unit in the lower section. The field is optional for unrestricted users and required for unit-scoped users.`

## Units

| Unit | File | Owns |
| --- | --- | --- |
| Signal | `apps/web/src/components/operational/opsSignals.ts` | No operating-unit gap. `AttentionSection` without `'locations'`. |
| Field rule | `apps/web/src/components/locations/LocationOperatingUnitField.tsx` | Label, options, helper, submit refusal. No session fetch of its own. |
| Form | `apps/web/src/components/locations/LocationForm.tsx` | One `useSessionQuery()`, the existing units query and leaf filter, one render site, the call into the refusal. |
| Copy constants | `operatingUnitHelp.ts` | The practice subtitle. |
| Docs | the three `docs/*.md` sources | The paragraphs in [Copy](#copy). `pnpm updocs` writes the copies. |

No new package, no new route, no new `packages/api-client` method. The form already saves through `useCreateLocationMutation` and `useUpdateLocationMutation`. Scope comes from `client.auth.currentSession` inside `useSessionQuery` (`apps/web/src/hooks/useSession.ts:9-16`, `packages/api-client/src/auth.ts:110-112`).

## Attack surface

For Blackhat. This card does not change a guard, a grant, an audit call, or a response shape.

- **Server stays the authority.** `POST /api/locations` and `PATCH /api/locations/:slug` still return 400 for a unit-scoped caller who omits or clears the unit (`locationController.ts:528-537` and `:731-741`). The form check is a mirror so that caller does not hit the 400 from a label that said optional. Equipment writes are unchanged (`equipmentController.ts:383` and `:579`).
- **Fail closed while scope is unknown (D7).** Offering `Unassigned` before `useSessionQuery` resolves would recreate B1-113 for one render. A 401 (`currentSession` returns null) is not the omitted-field case in `session.ts:58`.
- **`'none'` uses the optional label (D6).** Those callers already stop in `assertNonclinicalAccess` (`locationController.ts:495-497`) with 403, before the unit check. The card's carve-out is `'units'` only.
- **Granted units come from the list (D5).** `GET /api/operating-units` already returns only granted active units for a unit-scoped caller (`operatingUnitController.ts:199-206`). A second client filter on `principal.operatingUnitSlugs` would be a second source.
- **Empty grant list (D8).** The helper names a practice administrator as the person who can grant access. It does not offer a way to create a unit. Creating a unit is unrestricted-only (`docs/identity-and-auth-operations.md:547`).
- **Deactivate copy matches the write.** Deactivation deletes every grant on the unit (`operatingUnitController.ts:545`). The new sentence says that. It does not change the write.
- **Unassigned locations stay fail-closed for a units grant.** Docs keep that rule (`iwms-operations-and-portfolio-scoping.md:140`). Nothing in this change adds them to a units grant.
- **No PHI.** Copy, attention UI, and operator docs. No audit `details` change. No patient, log, or hostname in the tests.

BH113-N1 and BH113-N2 stay notes for Mark. This plan does not act on them (D15).

## Tests

Each row has a real entry point. Revert the matching production change and that row goes red. Do not assert an imported constant. Literals below are the spec strings.

`LocationForm.test.tsx` uses `onUnhandledRequest: 'error'` and does not stub `GET /auth/session` today (`apps/web/src/__tests__/locations/LocationForm.test.tsx:59-127`). Adding `useSessionQuery` makes the current three tests throw until they stub that route. Default stub: the principal shape already used at `apps/web/src/__tests__/locations/LocationList.test.tsx:72-94`, with `nonclinicalScopeKind` omitted, so those three tests stay on the optional field and still submit. The units cases override the stub.

The API row is a lock on checks that already exist. It passes before the UI change. It goes red if those two `if` blocks are removed. The UI rows are the ones that go red if the warning or the optional label stays.

| Id | Entry point | Assertion | What turns it red |
| --- | --- | --- | --- |
| QVR-113-AC1a | `buildOpsSignals` in `apps/web/src/__tests__/operational/opsSignals.test.ts` | Replace the test at `:408-435`. Active unassigned locations add no `gap:operating-unit:*` item. A second call with `{}`, only active unassigned locations, and empty contracts, licenses, and equipment returns `attention` length 0 and `worst === null`. | Putting the loop back. |
| QVR-113-AC1b | `groupAttentionItems` in the same file | Delete the test at `:514-527`. | The deleted `case` would make the title `2 locations need an operating unit`; without the case the same inputs become `2× Needs operating unit` (`opsSignals.ts:249`) and the old assertion fails. Deleting the test is the card's instruction. |
| QVR-113-AC1c | Render `PracticeSummaryCard`, `LocationSummaryCard`, `OperatingUnitSummaryCard`, `OpsMetricStrip`, and `OpsAttentionPanel` with the AC1a green `OpsSignals` | New test file `apps/web/src/components/operational/__tests__/unassignedLocationAttention.test.tsx`. Cards show `All clear`. The panel shows `All clear — nothing needs attention` and not `Needs operating unit`. The strip's Needs attention card has `data-variant="forest"` (`OpsMetricStrip.tsx:21-24` returns `forest` when `worst` is null; `SignatureCard` sets `data-variant` in `packages/core-ui/src/components/ui/metric-card.tsx:115-117`) and the value `0`. | The warning loop, or a card that still maps `warning` over a null `worst`. |
| QVR-113-AC2a | `OperatingUnitsHelpDialog` `variant="practice"` | `apps/web/src/components/operational/__tests__/OperatingUnitsHelpDialog.test.tsx:46` becomes `expect(screen.queryByText(/needs operating unit/i)).toBeNull()`. The existing `/for example a region or brand/i` assertion stays, and the new first paragraph contains that phrase. | Restoring the third paragraph. |
| QVR-113-AC2b | Admin operating-units route rendered by `OrgDetail.test.tsx` | At `:190`, exact text `No operating units`, and `/yet/` absent. `{ exact: true }` so a longer string does not pass. | The old title `No operating units yet`. |
| QVR-113-AC2c | `DeactivateOperatingUnitDialog` rendered open | New test next to the dialog. The access sentence is present. `/needing an operating unit/i` is null. The VCP sentence stays. Do not click confirm. | The old sentence. |
| QVR-113-AC2d | `OperatingUnitForm` opened for a practice owner | The description is `An optional group of locations within this practice.` | The old "non-overlapping" sentence. |
| QVR-113-AC2e | `OrgCreateWizard` | Rename the test at `OrgCreateWizard.test.tsx:80-92` to `shows sectioned scenarios and lists operating units and location tags as options for region/brand`. Keep `/operating units/i` and `/location tags/i`. Add `expect(screen.queryByText(/create operating units/i)).toBeNull()` on that screen. In the existing Multiple EHR instances test (`:94`), assert the same absence and that `A unit cannot span two EHRs` is on screen. | The old wizard note or scenario line 154. |
| QVR-113-AC3a | `LocationForm` create, session kind omitted | Label `Operating unit (optional)`. An `Unassigned` option. Name's element precedes the operating-unit label in the document. | The top-of-form render or the old label. |
| QVR-113-AC3b | `LocationForm` create, `nonclinicalScopeKind: 'units'`, list returns one leaf in the practice, one group unit, and one leaf in another practice | Label `Operating unit` and not `Operating unit (optional)`. No `Unassigned` option. The in-practice leaf is an option. The group unit and the other practice's leaf are not. Submit with nothing selected leaves the POST body unset and shows `Choose one of your operating units.` | Offering Unassigned, listing a group unit, or posting anyway. |
| QVR-113-AC3c | Same form, units list is a successful empty array, practice selected | Helper is the empty-grant sentence. The helper does not match `/create/i`. Submit does not POST. | A silent empty select, or a hint to add a unit. |
| QVR-113-AC5 | `POST /api/locations` and `PATCH /api/locations/:slug` through `createLocationsRouter` | New `it` in `apps/api/src/__tests__/nonclinicalScope/ouAccessSubdivision.api.integration.test.ts`. A unit-scoped caller, with one granted unit, gets 400 and `New locations must be assigned to one of your operating units.` when the body omits `operatingUnitSlug`. Create with that slug returns 201. `PATCH` with `operatingUnitSlug: null` returns 400 and `Locations must stay assigned to one of your operating units.` Use the file's existing `makeOrg`, `makeUser`, `saveMembership`, and `principalFor`. Made-up org and unit names. No production rows. | Deleting either check in `locationController.ts`. |

`pnpm lint`, `pnpm typecheck`, and `pnpm test` pass. The Archimedes calculator smoke test is the known QVR-99 flake. Do not edit it. If it fails, re-run and point to QVR-99.

Coverage target for the new field file is 90% lines and branches (R10.3). The proof is the rows above, not the percentage (R10.1, R10.2, R10.5).

## Out of scope

- Database columns, Zod request schemas, and `packages/api-client` method signatures.
- Deleting or migrating operating units that already exist.
- Financial MTD and VCP rollup trees (D14).
- `locationController` create and patch unit checks, and the equipment checks (D14).
- `NonclinicalAccessFields.tsx` (D15).
- The staff plan file. When that module is built, its needs-assignment view must not bring this signal back. This implementation does not edit that plan.
- Practice-group and portfolio help, except Question 1.
- Import-column help in `apps/web/src/components/import/importConfigs/locations.ts`.

## Deploy

No migration and no backfill. No flag.

The API process behavior does not change. The API image still changes, because `pnpm updocs` updates files under `apps/api/content/operator-docs/` that ship in that image. The web image changes.

Order: either image can ship first. The new web talks to today's API. Today's web keeps showing the warning until the web image ships, and it already survives a null unit. Stopping after one image leaves the other image on the old copy. No column is half-written. No Mark go for a data backfill.

## Implementation note

Write QVR-113-AC3b and QVR-113-AC1a first and confirm they fail on this master, then make them pass. The API lock (QVR-113-AC5) should pass on this master before any UI edit. If it does not, stop. The controller cites would be wrong.
