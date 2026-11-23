---
name: QVR-210 records details panel
overview: "A read-only clinician tree for every stored Noah action, built on the server from the same public legacy XML the Noah tab already reads. One shared panel replaces PublicTree. Encrypted and hidden identity nodes never carry a body. Plan only."
todos:
  - id: walker
    content: Server walker with the ordered label rule, exported limits, and a collapsed outline plus a capped expand.
    status: pending
  - id: panel
    content: NoahRecordTree in clinicalReview, used by the Noah patient detail action row on both routes.
    status: pending
  - id: auth
    content: Expand route on the existing clinical PHI gate, org scope, and the same audit action as the detail read.
    status: pending
  - id: leak-tests
    content: Synthetic tests for labels, order, units, stubs, Encrypted, hidden identity, limits, Visible, and no-leak surfaces.
    status: pending
  - id: docs
    content: Update the Noah tab description and the clinical-measures page, then sync operator docs.
    status: pending
isProject: false
---

# QVR-210 — Records details panel

Plan review R1 is folded below. Flo and Bob did not post a plan review. Thomas approved moving from plan to build. The build follows on this branch.

Base: master `3dc7c22e` for the citations below. Every `path:line` was read on that commit. Flo owns the spec. Thomas is the assignee. Bob’s spec R2.1 is Ready. Blackhat’s spec R2.1 is Approved, and Blackhat’s plan R1 is OK with fold-ins. BH210S-4, BH210S-5, BH210P-1, and BH210P-2 are closed in this plan. There is no `docs/research/QVR-210.md`.

Q1 through Q4 are closed on the card. Coverage is every stored Noah action. The panel lives in `apps/web/src/components/clinicalReview`. The tree does not count toward Visible. Identity-field labeling and the §3.1 minimum-data answer stay on QVR-214 Q5.

## Where the code is today

The Noah tab reads current captures at request time and returns a document per action. `NoahClinicalReviewService.detail` (`noahClinicalReviewService.ts:196-222`) calls `buildNoahEsActionDisplay` for every current `noah_es_action_locator` row. The public body is `data.legacyData.base64EncodedData` (`noahEsActionDisplay.ts:182-189`). The same screen is the customer route `apps/web/src/routes/clinical-review/noah/[patientSlug].tsx` and the admin route `apps/web/src/routes/admin/orgs/[slug]/clinical-review/noah/[patientSlug].tsx`. Both render `NoahPatientDetail`.

`buildNoahEsActionDisplay` (`noahEsActionDisplay.ts:31-151`) decodes that public XML only, under `NOAH_ES_DISPLAY_PARSE_CAP_BYTES` (`noahEsLimits.ts:23`, 1,048,576) and, on the detail request, `NOAH_ES_REVIEW_PARSE_BUDGET_BYTES` (`noahEsLimits.ts:26`, 4,194,304). An action already over either budget by the encoded length is stubbed before decode (`:77-95`). Parse reasons include `over_display_cap` and `over_review_budget` (`noahParseRejection.ts:11-12`). The action DTO is `presentation: 'public' | 'stub'` with `stubReason?: 'private' | 'unparsed'` (`noahClinicalReview.ts:16-28`).

Private handling is a silent strip. `hasPrivateSlot` (`:191-199`) looks at `privateBlob` and `PrivateBlob` only when the action has no public XML, and then returns `stubReason: 'private'`. `stripValue` (`:209-230`) drops a key when `isPrivateKey` matches and drops a string when `isLongBase64` matches. `isPrivateKey` (`:232-235`) is case-insensitive: the name contains `private`, or the name is exactly `ssnumber` or `photo`. `isLongBase64` (`:237-239`) is length at least 64 and the charset `A-Za-z0-9+/=`. Nothing is labeled Encrypted. The UI says “Private data, not displayed.” for a private stub (`NoahPatientDetail.tsx:137-140`).

`capTree` (`:241-276`) and `takeLeaf` (`:278-290`) then shorten the stripped tree. The constants are private: `MAX_DEPTH` 8, `MAX_LEAVES` 500, `MAX_BYTES` 32 × 1024 (`:11-13`). The root is passed at depth 1. A node deeper than 8 sets `shortened` and the rest of the walk stops, including siblings that were still in budget. A leaf is one JSON-stringified scalar. Past 500 leaves or 32,768 characters of those strings, later leaves are dropped. The response sets `shortened: true`. `PublicTree` (`NoahPatientDetail.tsx:153-180`) prints raw keys in `Object.entries` order and the sentence “The public document was shortened.” (`:143-146`). There is no expand control.

The route is `GET /api/cdr/noah/patients/:slug` (`cdr.ts:62-63`), behind `requireFeature(..., 'cdr.clinical-review.read')` (`cdr.ts:33`) and `requirePhiAccess()`. The detail audit is `cdr_noah_patient.read` on `cdr_patient`, with the patient id, slug, action count, and data types (`cdrNoahReviewController.ts:50-66`). The client method is `getNoahPatient` (`packages/api-client/src/cdr.ts:264-274`). The hook is `useNoahPatient` (`useNoahClinicalReview.ts:31-41`), enabled by `useClinicalPhiQueryEnabled`. Org switch and logout already clear that cache through `resetAllQueries`.

Clinician phrases for mapped sections already exist in `docs/noah-clinical-measures.md` and in `AUDIOGRAM_DISPLAY_LEGEND_LABELS` (`audiogram-display-key.ts:30-45`). Action headings already use `noahEsDataTypeLabel`. The chart and the speech table are the Visible surfaces. This master has no function that counts Visible cells, and the QVR-60 matrix is not in this tree. The clinical-measures page is on the operator-docs manifest (`manifest.ts:161-164`). `docs/noah-es-architecture.md` is not.

## Citation check

The display symbols the spec and the R2 reviews name are this tree. `buildNoahEsActionDisplay`, `PublicTree`, `capTree`, `hasPrivateSlot`, `isPrivateKey`, `isLongBase64`, `noahEsDataTypeLabel`, and the two limit exports match the lines above. The national-identifier strip is `noahEsActionDisplay.test.ts:34-54`. The fitting-envelope strip is `:57-74`. The shortened-tree case is `:100-113`. The parse-rejection line in the UI is `NoahPatientDetail.tsx:129-135`. The clinical-measures private-slot and envelope paragraphs are `docs/noah-clinical-measures.md:32`, `:70-72`, and `:92`.

Two review citations are off by a brace and do not describe different code. Blackhat R2 named `isPrivateKey` at `233-236`; the function is `232-235` and the comparison is line 234. Bob’s `capTree` range `241-289` is `capTree` through `276` plus `takeLeaf` through `289`; `takeLeaf` ends at `290`.

There is no second component, route, or dialog named a CDR Noah action view. The only tree is `PublicTree` on `NoahPatientDetail`. View JSON on the patient chart (`RawPayloadModal`) is a different read of chart captures and stays out of this card. QVR-214 Q3 owns who can open that payload.

The two surfaces that must share the tree are the two routes that already render `NoahPatientDetail`. The panel file is new. The action row imports it. Neither route file grows its own tree.

## Shape

One server walker, `buildNoahRecordTree`, in `apps/api/src/cdr/adapters/noahEs/noahRecordTree.ts`. `buildNoahEsActionDisplay` and the expand handler both call it. The React panel renders the DTO and does not re-classify keys, units, or limits.

The panel is `apps/web/src/components/clinicalReview/NoahRecordTree.tsx`. `NoahPatientDetail` replaces `PublicTree` with that panel. The action row stays read-only: disclosure buttons, no inputs, no content-editable text, no export control.

The detail response stops carrying the filled `publicDocument`. Each public action carries a collapsed outline: the root’s recorded name, its clinician or unknown label, and `expandable: true` when a public child remains inside the depth limit. The outline has no child values, no encrypted body, and no identity-field body. The first paint does not call expand.

Expand is `GET /api/cdr/noah/patients/:slug/actions/:captureSlug/tree`, with an optional `cursor` query. The handler loads the patient, the current locator, and the current capture in `principal.effectiveOrgId` only. It re-parses that action’s public XML under the display cap and walks to the cursor. It does not read `X-Org-Context`.

The cursor is an index path the server issued, assigned after the label rule below, so an index never addresses a hidden node. It is base64url JSON of the form `{ "i": [0, 2] }`. Each index is a non-negative integer. The array length is the depth of the node being expanded and cannot exceed `MAX_DEPTH`. A missing cursor expands the root. A cursor the server did not issue, a non-integer index, or a path longer than `MAX_DEPTH` is a 400 with the fixed detail “Tree cursor is not valid.” The error, the log, and the audit do not echo the cursor.

A continuation cursor is present only when public siblings remain at a legal depth and the next sibling can fit in a fresh response budget. The button name for a collapsed node is “Expand”. The button name for a continuation is “Show more”. A cutoff with no cursor renders one of these sentences and no button: “This branch stops at the node limit.”, “This branch stops at the size limit.”, “This branch stops at the depth limit.”

## Limits (BH210S-5)

Export the three constants from `noahEsActionDisplay.ts` and use those exports everywhere. Do not copy the numbers into a second module.

| Limit | Symbol | Value | What it bounds |
| --- | --- | --- | --- |
| Nodes | `MAX_LEAVES` | 500 | Leaves included in one response. A leaf is one included scalar, or one Encrypted marker. A hidden node is not a leaf and is not emitted. |
| Bytes | `MAX_BYTES` | 32,768 | Sum of `JSON.stringify(value).length` for included scalars, same cost `takeLeaf` uses today. An Encrypted marker costs the length of the word Encrypted and nothing for a body that was not serialized. |
| Depth | `MAX_DEPTH` | 8 | Document root is depth 1, matching `capTree(stripped, 1, budget)`. A path longer than 8 is refused. Children of a node at depth 8 are not returned. |

Each response, including the first expand and every later expand, starts a fresh leaf budget and a fresh byte budget. The server applies them while it walks, before it writes the response. Depth does not reset: it is the length of the index path from the document root. A client cannot raise the budget. The cursor carries indexes only, not a consumed-leaf counter, so the server does not trust the client for the cap.

A response that fills 500 leaves or 32,768 bytes while public siblings remain returns those siblings’ continuation cursor. That cursor is the expand control. The walk no longer sets a global shortened flag that drops later siblings of a deep node. A single leaf whose stringified text is longer than 32,768 is omitted, the size-limit sentence is shown, and that leaf is not retried. Past depth 8 the depth-limit sentence is shown and the node is not expandable.

The display parse cap and the review request budget stay. An action whose encoded floor or decoded size is over `NOAH_ES_DISPLAY_PARSE_CAP_BYTES` is the existing `over_display_cap` stub on the detail and on expand. Expand does not decode it. An action the detail stubbed as `over_review_budget` only because the shared detail budget was spent, and whose own size is under the display cap, keeps that stub on the detail and remains expandable. Expand of that one action parses it under the display cap. The review budget is a per-detail-request ceiling. It is not a reason to hide a single action that fits the display cap. A stored `over_parse_cap` or `base64_over_cap` rejection stays a stub and is not expandable.

## Plan review R1

Blackhat reviewed the plan and returned OK with two low fold-ins. Flo and Bob did not post. Thomas made the call to build.

**BH210P-1.** The eight keys are a closed identity list, not a map of `isPrivateKey`. Today’s `isPrivateKey` (`noahEsActionDisplay.ts:232-235`) is case-insensitive and matches any name containing `private`, or exactly `ssnumber` or `photo`. It does not match eight keys. Step 1 below is only `ssnumber` and `photo`, plus six conservative aliases of those two fields. Step 5 stays: a short key whose name contains `private`, and that is not the action slot or `PrivateFittingData`, is still omitted. A fuzzy identity matcher is not added.

**BH210P-2.** Blackhat agreed that an action stubbed only as `over_review_budget`, while under the display cap, can be expanded. That expand stays org-scoped, audited, and server-capped, and it returns no Encrypted body and no identity body. A crafted cursor cannot return a hidden body. The test is named under acceptance criterion 7.

## Label rule

Apply the first match. Later rules do not reopen it.

1. **Hidden identity.** Case-insensitive exact key. This is a closed identity list, not a rewrite of `isPrivateKey`. The list is `ssnumber`, `photo`, `ssn`, `socialsecuritynumber`, `nationalid`, `nationalidentifier`, `patientphoto`, and `photograph`. `ssnumber` and `photo` are the two exact keys today’s helper matches. The other six are conservative aliases of those two fields, so a different spelling is not shown either. Omit the node. No label, no placeholder, no value, no length, no prefix. A long opaque value on one of these keys stays omitted and is not labeled Encrypted. A key that is absent is omitted. Patient name, email, phone, and address are not on this list. How those fields are labeled or explained, and whether they should be requested, is QVR-214 Q5.
2. **Action private slot.** The keys `privateBlob` and `PrivateBlob`, and a present action-level slot from `hasPrivateSlot`. One node whose only text is `Encrypted`. No value, length, or prefix. When the slot is present beside a public document, the public document is still walked and the slot is that one Encrypted node.
3. **Named envelope.** Case-insensitive exact key `PrivateFittingData` only. The node’s only text is `Encrypted`. No value, length, or prefix. No other envelope name is added. The walker does not decode, decompress, or read an envelope header.
4. **Long opaque.** A string that matches today’s `isLongBase64`: length at least 64 and `/^[A-Za-z0-9+/=]+$/`. The node’s only text is `Encrypted`. No value, length, or prefix. This is the ambiguous-content rule. An unmapped public node with a short value, a number, a boolean, or public children stays on step 6.
5. **Other private names.** Any other key whose lowercase name contains `private`, and that steps 2 and 3 did not claim. Omit the node. No label and no body. Step 4 already labeled a long opaque value Encrypted, so this step is the short private-named key the old helper would have dropped. That key is not dumped and it is not given a new label.
6. **Public node.** A mapped recorded name uses the clinician label from `noahRecordTreeLabels.ts`. An unmapped name stays, with the visible label `Unknown` and the recorded name. Raw tag text is not the only label on a mapped node.

`isPrivateKey` is not the Encrypted rule. Steps 2 through 4 are. Step 5 is what keeps the rest of that helper’s private-name matches out of the response.

An Encrypted node’s DTO has `encrypted: true` and no `value`, `unit`, `length`, or `prefix` field. The response schema rejects an Encrypted node that still has `value`. The panel, given `encrypted: true`, renders the word Encrypted and no other text from that node.

## Units

The recorded number is shown as recorded. The walker does not convert a level and does not invent a unit. It does not read a reference-zero table.

The unit sentence applies only to these recorded names: `StimulusLevel`, `MaskingLevel`, `MaskingDBLevel`, `AdditionalMaskingLevel`, `Output`, `TargetGain`, and `SignalLevel`. Frequency, score, and every other number are shown as recorded, with no unit sentence.

The unit token is the nearest ancestor `StimulusdBWeighting`, when that element is present. The recognized tokens are the whole strings `HL` and `SPL`, trimmed, case-insensitive. A missing token shows the recorded number and the exact label `Unit missing`. Any other token shows the recorded number, the recorded token, and the exact label `Unit unrecognized`. The number is not rewritten as a different unit. A missing weighting element does not become HL.

## Nodes the walker keeps

Sibling order is the order `parseNoahXmlToJson` already emits. The walker does not sort keys, does not lift a single child to its parent, and does not drop a wrapper. Attribute keys stay where the parser puts them. The parser config in `sunoNoahXmlDecode.ts` stays as it is.

An unknown node is a public node step 6 does not map. It is present, and its label contains `Unknown` and the recorded name.

An unparsed node is a public node whose value is a string that still contains `<`, or a value that is not a string, number, boolean, null, array, or plain object. The node stays. Its label contains `Unparsed` and the recorded name. Its recorded text is included only when the label rule allows that text. The walker does not parse that string as a second document.

A whole-document parse rejection stays the action stub. The panel keeps the current reason line, `Parse rejected: {reason} ({byteSize} bytes).`, and does not replace the action with an empty card. `byteSize` on that stub is the rejection size already returned today. An Encrypted node does not gain a byte size.

## Acceptance criteria

1. **Shared tree.** `buildNoahRecordTree` builds the outline and every expand from the public legacy XML. `NoahRecordTree` is the only renderer. `NoahPatientDetail` uses it for every action the detail already lists, including real-ear, impedance, journal, fitting, and unmapped types. Both route files keep rendering `NoahPatientDetail` and do not import a second tree. Tests: `builds an outline for every stored action from the public legacy XML` in `noahRecordTree.test.ts`; `renders the shared tree from the patient detail action row` in `NoahRecordTree.test.tsx`, asserting both route files import `NoahPatientDetail` and that file imports `NoahRecordTree`.
2. **Clinician labels.** `noahRecordTreeLabels.ts` is the only label list. Each value is a phrase already present in `docs/noah-clinical-measures.md` or in `AUDIOGRAM_DISPLAY_LEGEND_LABELS`. Action headings keep `noahEsDataTypeLabel`. A mapped node’s accessible text includes the phrase. An unmapped node is kept. Test: `uses a clinician label from the shared list and keeps an unmapped node`.
3. **Order.** A synthetic document with siblings in a non-alphabetical order, and a child under the third sibling, round-trips that order and that nesting. Test: `keeps sibling order and does not promote or demote a node`.
4. **Units.** One level with no weighting, one with `SPL`, and one with an unrecognized token. The number is unchanged. Tests live in `shows Unit missing and Unit unrecognized without changing the recorded number`.
5. **Unknown, unparsed, stub.** Separate tests: `labels an unknown node and keeps it`, `labels an unparsed node and keeps it`, `shows a parse rejection stub with its reason`. The stub cases cover `over_display_cap` and `over_review_budget`. The unknown and unparsed fixtures are short public values, so they also fail if step 4 swallows them as Encrypted.
6. **Encrypted and hidden identity.** Tests, each asserting the marker string is absent from the returned JSON: `omits a national-identifier key with no label`, `omits a photo key with no label`, `omits a long opaque identity value without labeling it Encrypted`, `labels the action private slot Encrypted with no body`, `labels PrivateFittingData Encrypted with no body`, `labels a long opaque value Encrypted with no body`, `omits a private-named key that is not an envelope`, `keeps a short unmapped public node`. The Encrypted assertions also require that `value`, `length`, and `prefix` are absent and that the rendered text is the word Encrypted. An absent identity key adds no placeholder. The schema test `rejects an Encrypted node that still has a value` feeds a poisoned node through `noahClinicalReviewActionSchema`.
7. **Caps.** `stops a response at 500 leaves, 32768 bytes, and depth 8` imports `MAX_LEAVES`, `MAX_BYTES`, and `MAX_DEPTH`. `does not drop later siblings when one branch hits the depth limit` is the regression against today’s global `shortened` flag. `refuses expand past the depth limit with a non-expandable reason` and `does not decode an action over the display cap` cover the hard stop and the existing stub. `offers show more when public siblings remain inside the budget` covers the continuation cursor. BH210P-2: `expands an over_review_budget action that is under the display cap` in the route test. The detail stubs that action as `over_review_budget` and does not decode it. Expand returns the public tree, is limited to the caller’s org, writes `cdr_noah_patient.read`, stays inside the exported caps, and contains no Encrypted body and no identity body. `a crafted cursor does not return a hidden body` sends a cursor aimed at a hidden identity node and at an Encrypted node, and the response still omits those bodies.
8. **First paint.** `starts collapsed and does not fetch children until expand` renders the detail outline, asserts the child marker is absent, asserts the Expand button is present, and asserts the expand query is disabled until the click. The expand response’s children are capped by the same three symbols.
9. **Visible.** `is not imported by the chart, the speech table, or the display key` reads `audiogram-chart.tsx`, `audiogram-speech-table.tsx`, `audiogram-display-key.ts`, `BullseyeChartsPanel.tsx`, `BullseyeMeasurementsTable.tsx`, and `remMeasureSessions.ts`, and fails if any of them import `NoahRecordTree` or `buildNoahRecordTree`. The tree module does not import the chart or the speech table.
10. **Existing views.** The implementation diff does not touch `audiogram-chart.tsx`, `audiogram-speech-table.tsx`, the real-ear projection, `BullseyeMeasurementsTable.tsx`, `BullseyeEditableMeasurementsTable.tsx`, or `remMeasureSessions.ts`. The patient detail still links to the clinical chart. The tree is not mounted in place of the chart, the speech table, or the measurements table. Test: `does not render the audiogram chart or the speech table`.
11. **Same path, synthetic fixtures, no leak.** The tests in this section, plus the route tests below. No licensed pack file is opened. New fixtures are inline XML in the test file. They do not read `_sandbox/` or `_localdata/`. They do not import the licensed HIMSA suite.

## Auth, org scope, and audit

The expand route uses the same pair as the detail route: `requireFeature` for `cdr.clinical-review.read`, then `requirePhiAccess()`. There is no second guard and no operator bypass. A session without the feature gets 403 even when `bullseye.viewer` is granted. A session with `canAccessPhi === false` gets 403. A slug in another org gets 404. Those three responses contain none of the fixture markers and none of the other org’s names.

The capture is loaded only when its org is the effective org, it is the current capture for an action locator on that patient, and the locator is not removed. A capture slug alone is not enough.

Expand calls `req.audit.log` with `CDR_AUDIT_ACTIONS.noahPatient.read`, resource type `cdr_patient`, and the patient id. Details are the patient slug, the capture slug, and a cutoff boolean. They do not include node names, values, the cursor, or a byte size of an Encrypted node. The existing detail audit stays as it is. The audit writer continues to record the actor, the effective org, and the time.

The client method is `getNoahActionTree` on `packages/api-client` `cdr`, parsed with the response schema. The hook lives next to `useNoahPatient` and uses `useClinicalPhiQueryEnabled` and `useOrgContext`. The query key is the patient slug, the capture slug, the cursor, the org context, the org slug, and the practice key. It does not contain a payload. `resetAllQueries` already drops it on org switch and logout. The panel imports the hook, and the hook imports the client method.

## No-leak coverage

The marker strings from the synthetic fixtures must be absent in all of these, for both an Encrypted node and a hidden identity node:

- The panel’s rendered text, `innerHTML`, and accessible names.
- Problem responses for 400, 403, and 404.
- `console.log`, `console.warn`, and `console.error` during the walker and the expand handler. The walker does not log the document.
- The JSON returned by detail and by expand, including after the client schema parses it.
- The React Query key and the cached detail and expand bodies.
- The committed test source, which may contain the marker only as the value the assertion expects to be absent.
- Copy and export. The panel has no export control and no clipboard write. Selecting text can copy only what the panel rendered.

The same assertions cover a long opaque identity value, so it is absent and the word Encrypted is not used for it. The word Encrypted is present for the private slot, `PrivateFittingData`, and a long opaque public value, and that word is not followed by a length or a prefix of the payload.

There is no telemetry call on the Noah patient detail today. The panel and the hook do not add one.

## Docs

`docs/noah-es-architecture.md` section 9 describes the Noah tab as a bounded tree with a shortened notice. Update that paragraph so the tab is a collapsed tree, expand is capped by the three exported limits, a private slot and `PrivateFittingData` show as Encrypted, the hidden identity keys are omitted, and a cutoff is a visible reason. The paragraph keeps the statements that the screen decodes the public wrapper only, does not return the raw payload, and is not read by Bullseye or the Arrow Speech Index.

`docs/noah-clinical-measures.md` gains a short paragraph in the manufacturer-private section: the review tree labels `PrivateFittingData` Encrypted, does not decompress it, and does not count toward Visible. The page stays free of pack values and of links to repo-only paths. Run `pnpm updocs` so `apps/api/content/operator-docs/noah-clinical-measures.md` matches. The connection-operations page does not describe this tree and stays as it is.

## Tests to run

`pnpm --filter @quiver/api exec vitest run src/cdr/adapters/noahEs/__tests__/noahRecordTree.test.ts src/cdr/adapters/noahEs/__tests__/noahEsActionDisplay.test.ts src/__tests__/routes/cdrNoahReview.routes.test.ts`

`pnpm --filter @quiver/web exec vitest run src/__tests__/clinicalReview/NoahRecordTree.test.tsx src/__tests__/clinicalReview/NoahPatientList.test.tsx`

`pnpm updocs` after the clinical-measures edit. The existing display test that expects “Private data, not displayed.” moves to the Encrypted assertion. The route test that detail JSON contains no payload text gains the same assertion on the expand response.

## Risks

- A global shortened flag, kept from `capTree`, would again drop siblings of a deep branch with no reason. The sibling-order test and the depth-limit regression both have to stay.
- Reusing `isPrivateKey` as the Encrypted check would label `ssnumber` and `photo` Encrypted. Step 1 runs first, and the long-opaque identity test locks it.
- A fuzzy “identity-like” match on substrings would hide ordinary public nodes. The hidden list is exact keys only.
- Treating a missing weighting element as HL would invent a unit. The unit test uses a level with no weighting and expects `Unit missing`.
- Putting child values on the detail response would dump the tree on first paint. The outline DTO and the disabled expand query lock that.
- An unsigned cursor that carried a consumed-leaf counter could be reset by the client. The cursor carries indexes only, and each response applies the exported caps itself.
- Wiring the panel into the chart, the speech table, or the display key would make it a Visible surface. The import scan fails closed.
- Showing `Private data, not displayed.` beside Encrypted would be a second label for the same slot. The private stub becomes the Encrypted node.

## Out of scope

Visible counts, the display key, `AudiogramChart`, `AudiogramSpeechTable`, and the real-ear measurements tables and projections. Decoding, decompressing, or dumping a private slot, a manufacturer envelope, an identity value, or a long opaque string. Unit conversion and reference-zero tables. Editing a record. Licensed pack files. The capture and projection pipelines, including `sunoNoahXmlDecode.ts` and the private-blob decoder. A new route with a weaker guard. A new identity-field label, which is QVR-214 Q5. View JSON on the patient chart. Patient demographics on the Noah tab, which stay on the existing card. CI, rulesets, required checks, and the ingest-guard allowlist.

## Open questions

| Question | Owner | Resolution |
| --- | --- | --- |
| Are the customer and admin Noah patient routes the two surfaces that must share the tree? | Thomas | Answered. Both render `NoahPatientDetail`. That component imports `NoahRecordTree`. No other surface is added. |
| Is the eight-key hidden list the right closed set? | Flo, with Blackhat | BH210P-1. The eight keys are a closed identity list: `ssnumber` and `photo`, plus six aliases. They are not a map of `isPrivateKey`. Step 5 still omits a short private-named key that is not an envelope. Flo did not post plan R1. Thomas proceeded with this list. |
| Should a detail request that hits the review budget leave the small action expandable? | Blackhat | Answered yes, with BH210P-2. Expand of that one action is org-scoped, audited, and server-capped, and it carries no Encrypted or identity body. A crafted cursor cannot return a hidden body. An action over the display cap is still not decoded. |

## Code R1 fold-ins

Code review R1 (Flo, Bob, Blackhat — approved with non-blocking nits) folded in on `feat/QVR-210` after the build, without changing the spec decisions, the closed identity list, or the 500-leaf / 32,768-byte / depth-8 limits. All fixtures are synthetic and inline, with obvious test-marker strings and no licensed pack files.

- Alias coverage (Flo, BH210C-1): `noahRecordTree.test.ts` now asserts omission — no label, placeholder, or Encrypted node — for each alias in the closed identity list (`ssn`, `socialsecuritynumber`, `nationalid`, `nationalidentifier`, `patientphoto`, `photograph`) plus a mixed-case variant, next to the existing `Ssnumber`/`Photo` tests, so a typo in the list fails a test.
- Photo no-leak scan (Bob): the over-budget and crafted-cursor unit cases and the route 403/404/400/expand cases now scan for a photo identity marker beside the national-identifier marker across responses, error bodies, logs, and the expand response; the web panel test renders a fixture whose source document had both identity keys and asserts neither marker reaches the rendered UI.
- Root-expand Encrypted marker (BH210C-2): `expandNoahRecordTree` now prepends the same `Encrypted` node (no value, unit, length, or prefix) on a root expand as the outline does, so outline and expand match for an action with a private slot; the private body stays excluded. Covered failing-first at unit level and at service level with an over-budget action that has a private slot.
- Dead branch (Bob): nothing in production still writes a `private` stub reason — a private slot is now a public outline whose first node is Encrypted — so the `private` branch in `NoahRecordTree.tsx` and the `private` value in the action stub-reason type and response schema are removed. The one remaining writer was a web test fixture, updated to the public Encrypted outline shape.
