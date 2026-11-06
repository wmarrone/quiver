---
name: QVR-154 MCP redaction
overview: "Build plan for QVR-154 on feat/agent-operable-quiver. One MCP-only redaction step strips internal numeric id and orgId. Plan R1 fold-ins are in: replay redacts only the inner route record, get_practice keeps multipart failures, and C1–C3 are closed rulings."
todos:
  - id: classification
    content: "Add iwmsRedaction.ts: exhaustive classification, derived removal tree, redactIwmsBody, write-resource map"
    status: pending
  - id: reads-practice
    content: Redact list/get before the cap; redact get_practice parts including success siblings on a partial failure; drop list_practices id; project read/practice problems
    status: pending
  - id: writes-replay
    content: Redact composed.body before the success envelope; on replay redact only the inner route record and rebuild the envelope; leave refused, outcome-unknown, data_hash, and D9 detail alone
    status: pending
  - id: tests-docs
    content: Map AC1–AC15 including members and document writes, the sibling failure, and the audit regression; next commit subject is QVR-154; coverage files and operator-docs line
    status: pending
isProject: false
---

# QVR-154 hide internal ids and fix MCP error shapes

This file is the plan. It lives at [`.cursor/plans/qvr-154_mcp_redaction.plan.md`](.cursor/plans/qvr-154_mcp_redaction.plan.md) on `feat/agent-operable-quiver`, the QVR-25 rollup. Plan and build commits land on the rollup. No card branch. Only Mark merges the rollup to `master`.

Base inspected: `feat/agent-operable-quiver @ e84071a9` (QVR-127 R2 re-sync). Plan R1 reviewed the same file at `cfe7615b`. Card: [QVR-154](https://linear.app/arrow-audiology/issue/QVR-154/iwms-and-practice-agent-tools-hide-internal-ids-and-orgid-fix-error). Authoritative text is the live card plus LeBron’s requirements ruling `fd6e96d3` (2026-11-06): Mark’s 11:21 / 11:23 / 11:24 AM CT rulings stand. The card’s code notes were taken at `7fbfcb82`. Bob re-checked the choke points at `cfe7615b` and they still match the lines below. Where the card and this head differ, this plan follows the code and says so.

No PHI, hostnames, ARNs, account IDs, or secrets in the plan, commits, or fixtures.

## Plan R1 fold-ins

Sources: LeBron `a8cb46b1`, Bob `71cd3880`, Blackhat `87f2bb1c`. Mark may overrule C1–C3 later. They are closed for this build.

- BH154P1-1 / Bob #2 (must). Replay redacts only the inner route record. D3 and AC11.
- BH154P1-2. A failed `get_practice` with a successful sibling. AC12.
- BH154P1-3. `operating_unit_members` update and `document` update success. AC3, AC10, and AC11.
- BH154P1-4. Audit detail regression beside the AC14 console spy.
- C1, C2, and C3. Ruled in the Rulings section. Not open debates.
- Bob #1. The pushed tip subject says QVR-157. That is a typo. This file has no QVR-157 wording. The next commit subject uses QVR-154. Do not amend or rewrite that pushed commit.
- Bob #3. AC12 below already matches C2. The build follows this plan.
- Informational, not scope. BH154P1-5: preview follow-up stays a later card (C3). BH154P1-6: unclassified keys are still copied at runtime; fail-closed stays R3a and AC15. BH154P1-7: the D5 operator-docs line stays as written.

## What is already true on this head

QVR-123, QVR-124, QVR-125, QVR-126, and QVR-127 are on the rollup. The card’s “if QVR-124 is not merged, do the read half only” note is obsolete. The write half is in this change.

- Reads: [`readIwmsResource`](apps/api/src/mcp/iwmsReadTool.ts) returns the composed body straight into [`capIwmsList`](apps/api/src/mcp/iwmsListCap.ts) / `capIwmsSingle` (lines 75–79). A non-200 returns `{ status, problem: result.body }` with the full problem (lines 67–73). That pass-through still matches the card.
- The ten resources are [`IWMS_RECORDS`](apps/api/src/mcp/iwmsRecordCatalog.ts), including `document`. `org_profile` has `slugSegment: null`. Its list body is one object.
- Writes: [`runIwmsWrite`](apps/api/src/mcp/iwmsWriteTool.ts) returns `{ body: composed.body }` on success, then adds `created: true` for an org-profile 201. Replay returns the stored result before any redaction (lines 141–143). `data_hash` is already `hashIdempotencyData` of the route-parsed input in [`createIwmsRecordTool.ts`](apps/api/src/mcp/createIwmsRecordTool.ts). 5xx, timeout, and throw store and return [`IWMS_WRITE_OUTCOME_UNKNOWN`](apps/api/src/mcp/iwmsWriteTool.ts). 4xx is not stored.
- [`problemFields`](apps/api/src/mcp/iwmsWriteTool.ts) keeps `type`, `title`, and `status`, and also copies `detail` when it is one of six fixed owner-practice sentences (`OWNER_PRACTICE_DETAILS`, lines 87–109).
- [`executeGetPractice`](apps/api/src/mcp/getPracticeTool.ts) returns `practice`, `locations`, and `operatingUnits` unredacted. Failures keep that envelope (or `{ practice }` only on a default-org 400). [`problemPart`](apps/api/src/mcp/getPracticeTool.ts) passes the route problem through.
- [`projectPractices`](apps/api/src/mcp/listPracticesTool.ts) sets `id` to the route `orgId` (lines 25–29).
- [`ScheduledWorkItemResponse`](packages/types/src/scheduledWork.ts) is still the eight fields the card names. No `id` or `orgId`.
- Tool description constants for the six in-scope tools do not mention `orgId` or an internal numeric id. Definition-tool “id” is a metric id and stays out of scope.
- Deactivate calls `runIwmsWrite`. Preview does not. Preview reads `record.id` before it returns the capped record ([`previewIwmsDeactivationTool.ts`](apps/api/src/mcp/previewIwmsDeactivationTool.ts) lines 22–25 and 72–114).
- MCP logs in this layer are `console.error` of `{ event, mcpCallId }` only. Compose does not log bodies.

```mermaid
flowchart LR
  compose[composedGet or composedWrite]
  redact[redactIwmsBody]
  cap[capIwmsList or capIwmsSingle]
  store[idempotency store]
  agent[tool result]
  compose --> redact
  redact --> cap
  redact --> store
  cap --> agent
  store --> agent
```

## Decisions

### D1. One new module owns classification, the runtime removal tree, and redaction

Add [`apps/api/src/mcp/iwmsRedaction.ts`](apps/api/src/mcp/iwmsRedaction.ts). No second copy of the field list.

The card’s background example, a flat `Record<IwmsListResource, readonly ('id' | 'orgId')[]>`, cannot say that `hours` is a nested classification rather than a stripped key. R3a wins. The runtime structure is a tree derived from the classification in this module:

- A node is `{ strip: ReadonlySet<string>, nested: Readonly<Record<string, Node>> }`.
- `strip` contains only keys whose classification is `'strip'`.
- `nested` contains only keys whose classification points at another classification.
- Derivation is one function. Call sites do not list `id` or `orgId` themselves.

`satisfies` ties each classification object to its Response type. A missing key, a `'keep'` on an object or object-list, or a nested object with no classification of its own fails `pnpm --filter @quiver/api typecheck`. Tests under `src/` are in that `tsc` program ([`apps/api/tsconfig.json`](apps/api/tsconfig.json) includes `src`).

Classification rule, applied to `Required` keys and `NonNullable` values:

- A scalar, including `string | null`, `number | null`, and `reactivated?: true`, is `'keep'` or `'strip'`.
- A `string[]` (or any list whose element is not an object) is `'keep'` or `'strip'`. These stay `'keep'`: `tagSlugs`, `legalNames`, `dbaNames`, `locationSlugs`, `appliesToLocationSlugs`, `appliesToPracticeSlugs`.
- An object, or a list of objects, is `'strip'` or `{ nested: <that type's classification> }`. `'keep'` is a type error on those fields.

Only `id` and `orgId` are `'strip'`. A unit test walks the runtime tree and fails on any other strip key. `OrgOperationalProfileResponse.id` is `number | null` and is still `'strip'`.

Resources and nested types the tools actually return:

- `location` → `LocationResponse`. Nested: `hours` → `LocationHoursEntry`, `ehrLinks` → `LocationEhrLinkResponse`, `backgroundWork` → `ScheduledWorkItemResponse`. All three nested types are keep-only today.
- `operating_unit` → `OperatingUnitResponse`. Nested: `memberLeafUnits` → `OperatingUnitMemberLeaf`, `memberLocations` → `OperatingUnitMemberLocation`. Keep-only today.
- `location_tag` → `LocationTagResponse`. Flat.
- `org_profile` → `OrgOperationalProfileResponse`. Flat. `reactivated` is `'keep'`.
- `contact`, `vendor`, `equipment`, `vendor_contract`, `ops_license`, `document` → their Response types. Flat aside from the string lists above.
- Do not classify `CreateDocumentResponse`, `DownloadUrlResponse`, `OpsScopePracticesResponse`, `LocationMergeResponse`, or definition payloads. No in-scope tool returns them.

The removal map is `Record<IwmsListResource, Node>`. A missing resource fails typecheck. [`IWMS_LIST_RESOURCES`](packages/types/src/assistantGrant.ts) is the key source. A test loops that array and expects a node, as the AC5 backstop.

### D2. Redaction returns a new value and removes only classified strip keys

`redactIwmsBody(body, resource)`:

- An array maps each element and keeps order.
- A non-array record is one route record. That covers the org-profile list and `composed.body` before it is wrapped. It does not cover an `IwmsWriteResult` wrapper (`{ body, isError }` or `{ body: { body, created } }`). Call sites pass the inner record only.
- Walk `Object.keys` of the input so surviving keys keep their order.
- A strip key is omitted. A nested key rebuilds a new object or a new array through that node. `null` stays `null`.
- A keep scalar is copied. A keep array is copied with `slice` so the input array is not shared.
- A key with no classification entry is copied onto a new object. This is a removal list. It is not an allowlist and it does not match key names. BH154P1-6 records that copy as informational. Do not turn it into a drop-unknown-keys change. Fail-closed stays the typecheck in D1 and AC15.
- `undefined`, `null`, numbers, and strings are returned as themselves.
- The function does not call `console`. It does not mutate its argument.

`get_practice` does not pass the wrapper through that function. It redacts `practice` with `org_profile`, `locations` with `location`, and `operatingUnits` with `operating_unit`, and only when that part is a record or an array of records. A part that is already `{ status, problem }` is not treated as a location row.

### D3. Where the step runs

Reads, in [`readIwmsResource`](apps/api/src/mcp/iwmsReadTool.ts), after a 200 and before `capIwmsList` / `capIwmsSingle`. The cap measures the redacted value. The composed `result.body` is not passed to the cap and is not logged.

`get_practice` success: redact the three parts before the `kind: 'ok'` return. This tool has no list cap. Do not add one.

Writes, in [`runIwmsWrite`](apps/api/src/mcp/iwmsWriteTool.ts). Today one early return sends every non-claimed claim through unchanged (lines 141–143 at `cfe7615b`). Replace that single return with separate handling. BH154P1-1 / Bob #2.

- Fresh success (`outcome === 'ok'`): redact `composed.body` before `toolResultFor` builds `{ body }`. The object stored and the object returned are that same redacted result. Do not redact the wrapper.
- The org-profile `created: true` flag is added on the wrapper after redaction. It is not a field of `OrgOperationalProfileResponse`.
- `claim.kind === 'replay'`: map `write.resource` through the write→list map below. Redact only the inner route record at `result.body.body` when that record is present. Rebuild `{ body: redactedRecord }` and keep `created` on the wrapper when the stored envelope had it. Return the new envelope. Do not call `redactIwmsBody` on the wrapper. Do not write the row again. Do not compose. Do not audit.
- `claim.kind === 'refused'`: return the refusal unchanged. That is `IDEMPOTENCY_IN_PROGRESS` or `IDEMPOTENCY_MISMATCH`.
- A replay whose stored body is the outcome-unknown constant returns `IWMS_WRITE_OUTCOME_UNKNOWN` unchanged. Do not run record redaction on it and do not rebuild that sentence.
- Validation strings are not on the claim path. They stay the existing `kind: 'invalid'` strings.
- `data_hash` stays where it is. Do not hash the result.

Write resource → response classification, as `Record<IwmsUpdateResource, IwmsListResource>` in the same module so a new write resource fails typecheck:

- `operating_unit_members` → `operating_unit` (the PUT returns `OperatingUnitResponse`).
- Every other [`IwmsUpdateResource`](apps/api/src/mcp/iwmsWriteCatalog.ts) maps to the same `IwmsListResource` name, including `document`.

Deactivate uses `runIwmsWrite`, so its success body is redacted by this choke point. That is the card’s “applied by `runIwmsWrite` on success bodies,” not a new tool. Preview stays unwired. C3 is ruled below.

`list_practices` does not use the IWMS tree. [`projectPractices`](apps/api/src/mcp/listPracticesTool.ts) stops copying `orgId` onto `id`. It still requires `orgId` to be a number before it accepts the row, so a malformed ops-scope payload still returns `LIST_PRACTICES_UNREADABLE`. The projected row is `{ slug, name }` only. `ehrSystem` and `ehrPracticeId` on `OpsScopePractice` are already not copied. Leave them that way.

### D4. Error shapes

Add `projectToolProblem(status, body)` next to the redaction module, or in a sibling [`apps/api/src/mcp/mcpToolProblem.ts`](apps/api/src/mcp/mcpToolProblem.ts) if that keeps the redaction file about fields only. Either way it is a new assistant source and goes on the coverage list.

It returns `{ status, problem }` where `problem` has only:

- `type` when the route body has a string `type`
- `title` when the route body has a string `title`
- `status` from the route body when that is a number, otherwise the HTTP status

No `detail`, no extensions, no input echo, no ids. A non-record body becomes `{ status, problem: { status } }`, matching the write 403-non-JSON case.

Use it in:

- [`readIwmsResource`](apps/api/src/mcp/iwmsReadTool.ts) on the non-200 path
- [`problemPart`](apps/api/src/mcp/getPracticeTool.ts) and `UNFILTERABLE_PART` (add `status: 500` inside `problem` via the projector; do not invent a title)
- [`executeListPractices`](apps/api/src/mcp/listPracticesTool.ts) on the non-200 path

Do not use it for definition tools, preview, denied, unauthorized, or internal. Those stay as they are.

Leave [`problemFields`](apps/api/src/mcp/iwmsWriteTool.ts) and `OWNER_PRACTICE_DETAILS` unchanged. C2 is ruled: read and practice errors omit `detail`; writes keep the fixed owner-practice sentences.

Validation stays `kind: 'invalid'` with the strings already in the tools (`IWMS_INPUT_REJECTED`, `ORG_PROFILE_USE_LIST`, `IDEMPOTENCY_KEY_RULE`, `LIST_PRACTICES_UNREADABLE`, the practiceSlug length string, write `argumentRejectionDetail` / route messages). The router already turns that into `{ error: detail }` ([`assistantMcp.ts`](apps/api/src/routes/assistantMcp.ts) lines 261–262). Do not reshape validation into a problem object.

Idempotency 409 and 422 stay [`IDEMPOTENCY_IN_PROGRESS`](apps/api/src/services/assistant/assistantWriteIdempotency.ts) and `IDEMPOTENCY_MISMATCH`. They already have no key, hash, resource, slug, or stored result. Do not add fields.

Read and practice timeouts still throw `compose timeout`. The router still answers `{ error: tool.failureMessage }`. Write 5xx, timeout, and throw still return `IWMS_WRITE_OUTCOME_UNKNOWN`. Do not make read 5xx into that constant. AC8 says a read 5xx is the projected problem.

### D5. Descriptions and operator docs

No description rewrite is needed on this head. Add a unit test that `LIST_IWMS_RECORDS_DESCRIPTION`, `GET_IWMS_RECORD_DESCRIPTION`, `CREATE_IWMS_RECORD_DESCRIPTION`, `UPDATE_IWMS_RECORD_DESCRIPTION`, `GET_PRACTICE_DESCRIPTION`, and `LIST_PRACTICES_DESCRIPTION` do not contain `orgId` or `numeric id`. Do not change definition-tool text.

Operator docs, one new sentence in both [`docs/assistant-mcp-operations.md`](docs/assistant-mcp-operations.md) and [`docs/assistant-mcp-architecture.md`](docs/assistant-mcp-architecture.md), in the paragraph that already says tax IDs and account numbers reach the assistant host:

These fields reach the assistant’s model provider: owner EHR tenant ids (`ownerEhrSystem`, `ownerEhrPracticeId`, `ehrLinks[].ehrId`), `taxId`, unmasked `accountNumber`, `serialNumber`, and `internalCode`.

Also correct the two sentences this change makes false, in the same edit:

- Operations: `list_practices` “each entry has a slug, a name, and a numeric id.”
- Architecture: get-practice “Returned fields are the endpoint JSON, including numeric ids.”

Say the agent handle is `slug`, and the tool result does not include the internal numeric `id` or `orgId`. Then `pnpm updocs`. Do not hand-edit `apps/api/content/operator-docs/`. Do not edit sanitize determination rows, hashes, or `infra/ops/sanitize`.

### D6. What does not change

HTTP route bodies, controllers, [`packages/types`](packages/types) DTOs, web app, definition tools, audit row shapes, `details.assistant`, idempotency hashing, the outcome-unknown constant, preview’s dependent-count read of `record.id`, and the write owner-practice `detail` allowlist.

## Rulings

LeBron `a8cb46b1` accepted C1–C3. Mark may overrule later. The build follows these rulings and does not leave them open.

### C1. Ruled: keep multipart get_practice envelopes

Keep the QVR-123 envelopes. Do not collapse a failure to one root `{ status, problem }`.

- Default-org profile 400 stays `{ practice: { status, problem } }` only ([`getPracticeTool.test.ts`](apps/api/src/mcp/__tests__/getPracticeTool.test.ts) lines 215–220).
- A later part failure keeps the other parts ([same file](apps/api/src/mcp/__tests__/getPracticeTool.test.ts) lines 357–361).
- A non-array locations body stays the unfilterable 500 part beside the other parts.
- [`docs/assistant-mcp-architecture.md`](docs/assistant-mcp-architecture.md) keeps describing those envelopes.

Project each problem object. Redact every successful sibling so `id` and `orgId` are gone. AC12 checks those per-part problems. BH154P1-2 adds the sibling assertion.

### C2. Ruled: keep QVR-124 D9 fixed write details

`problemFields` still copies six fixed owner-practice `detail` strings. The card’s “D9 already allows only type, title, and status” parenthetical does not match this head. [`iwmsWriteTool.test.ts`](apps/api/src/mcp/__tests__/iwmsWriteTool.test.ts) expects the fixed sentence to pass and a sentence that appends a slug to be dropped.

Leave `problemFields` as it is. Read and practice problems use `projectToolProblem` and never gain that allowlist. Write AC12 keeps the approved fixed detail and drops an injected extra `detail` and a fake `orgId` extension. Bob #3: this AC12 is what the build follows.

### C3. Ruled: preview stays out of this card

`preview_iwms_deactivation` is not on the tool list. It still returns the capped route record, so `id` and `orgId` still reach the agent, and its non-200 path still passes the full problem through. It reads `record.id` before the return to count dependents. Do not redact it and do not change its error shape.

Track that on a later card. BH154P1-5 is that note, not work on this card. Deactivate success stays covered because deactivate calls `runIwmsWrite`.

### Doc sentences beyond the one required line

D5 corrects two sentences the card did not name. Leaving them would make the operator docs contradict R10. BH154P1-7 accepts that residual. It is a docs correction, not a behavior change.

## Acceptance mapping

- AC1. List, and get where `slugSegment` is not null, for every `IWMS_RECORDS` entry including `document`. Org profile is the list tool and a single object. `get_practice` walks `practice`, `locations`, and `operatingUnits`. Assert no `id` or `orgId` key at any depth. Route fixtures contain both.
- AC2. Same fixtures. Content values match, including `slug`, `ownerOrgSlug`, `ownerEhrSystem`, `ownerEhrPracticeId`, `ehrLinks[].ehrId`, `taxId`, unmasked `accountNumber`, `serialNumber`, `internalCode`, and the eight `backgroundWork` fields on a location that has them. Array order matches.
- AC3. `create_iwms_record` and `update_iwms_record` for `location_tag` omit `id` and `orgId` and keep `ownerEhrSystem` and `ownerEhrPracticeId`. A replay with the same key and data does too. BH154P1-3 adds two update successes beyond `location_tag`: `operating_unit_members`, which must use the map to `operating_unit`, and `document`. Both omit `id` and `orgId` and keep content fields (`memberLeafUnits` / `memberLocations` on the unit; `title`, `documentType`, `notes`, and `hostSlug` on the document).
- AC4. Integration, session cookie, not MCP: `GET /api/location-tags`, `GET /api/locations`, `GET /api/operating-units` still have `id` and `orgId`. `POST` and `PATCH /api/location-tags` still return every response field. No web test edits.
- AC5. `Record<IwmsListResource, Node>` plus a test that every `IWMS_LIST_RESOURCES` entry has a node.
- AC6. A list whose serialized tool result is over `IWMS_LIST_CHAR_CAP` only while `id` and `orgId` are present comes back `truncated: false` with every redacted row. A second list that is still over the cap after redaction is truncated from the redacted array.
- AC7. New sources on [`assistantCoverageFiles.ts`](apps/api/scripts/assistantCoverageFiles.ts). New unit test file on `assistantTests` in [`vitest.integration.config.ts`](apps/api/vitest.integration.config.ts), or the 90% job never runs it. Existing read-tool tests stay, with the field removals below.
- AC8. Read 4xx and 5xx fixtures include `detail` and an extension `{ orgId: <distinct> }`. The tool result’s problem has only `type`, `title`, and `status`.
- AC9. Field-name snapshots for read and write success bodies, per resource, including `hours`, `ehrLinks`, and `backgroundWork`.
- AC10. Deep walk of the serialized result for list, get, `get_practice`, `list_practices`, create, update, and replay. Include the `operating_unit_members` and `document` update successes from AC3. Fixture `orgId` and internal numeric ids appear under no key. Content sentinels, including `ownerEhrPracticeId` and `ehrLinks[].ehrId`, use different values and are not treated as leaks.
- AC11. Seed a stored success envelope whose inner record still has `id` and `orgId`. Replay maps the write resource, redacts only that inner record, and rebuilds the envelope. The returned inner record has neither those keys nor their values, and it still has the content fields. Wrapper keys `body` and `created` stay. A refused claim and an outcome-unknown replay equal the existing constants, with no redaction pass. `data_hash` is unchanged. A fresh create stores the redacted inner record (assert the `store` argument in the unit test, and `result_json` in the integration test). Do not update the seeded legacy row. The same inner-record proof covers one `operating_unit_members` replay and one `document` replay (BH154P1-3).
- AC12. Table over list, get, create, update, get_practice, and list_practices. Paths: 4xx, 5xx, timeout, idempotency 409, idempotency 422, validation. Inject `detail` and a fake `orgId` extension where a route problem exists. Read and practice problems are projected per part (C1). BH154P1-2: one `get_practice` case fails one part and lets a sibling succeed. The sibling has no `id` or `orgId` at any depth. Each error part has only the projected problem fields. The envelope stays multipart. Write 4xx keeps D9, including the fixed owner-practice detail, and drops any other detail and the extension (C2). Write 5xx and timeout stay `IWMS_WRITE_OUTCOME_UNKNOWN`. Read and practice timeouts stay the tool `failureMessage`. 409 and 422 equal the two constants. Validation equals the existing fixed string and does not contain the rejected input.
- AC13. Deep-compare the composed body before and after redaction. Also mutate the redacted output and compare the input again.
- AC14. Spy on `console.log` and `console.error` around redaction and a read/write success. A sentinel `orgId` from the pre-redaction body is absent from every log line. BH154P1-4, same tests: the `assistant.mcp` detail object and the entity audit detail object contain no route body and no `taxId`, `accountNumber`, `orgId`, or internal numeric `id` keys. Do not change audit row shapes. This locks the current rows.
- AC15. In [`iwmsRedaction.test.ts`](apps/api/src/mcp/__tests__/iwmsRedaction.test.ts), `@ts-expect-error` cases: an extra scalar on a Response type with no classification entry; an extra object or object-list field marked `'keep'`; an extra object field whose nested classification omits one of its keys. A runtime assertion that every strip key is `id` or `orgId`. The write-resource map covers every `IwmsUpdateResource`.

Intentional updates to existing tests, and nothing else in those files:

- [`iwmsWriteTool.test.ts`](apps/api/src/mcp/__tests__/iwmsWriteTool.test.ts): the org-profile 201 expectation drops `orgId`. Replay of a clean body still works. The fixed owner-practice `detail` expectation stays.
- [`getPracticeTool.test.ts`](apps/api/src/mcp/__tests__/getPracticeTool.test.ts): success bodies drop `id` and `orgId`. The failed-locations `toEqual` drops `id` from the sibling profile. Problem objects gain `status` when the fixture omitted it. Envelope keys stay.
- [`listPracticesTool.test.ts`](apps/api/src/mcp/__tests__/listPracticesTool.test.ts): projected row is `{ slug, name }`.
- [`assistantIwmsDeactivate.test.ts`](tests/integration/assistant/assistantIwmsDeactivate.test.ts) `created()` only reads `slug`. Leave the `as { id: number }` cast unless a real assertion fails. Preview tests that expect `record.id` stay. C3 leaves preview out of this card.

## File touch list

New:

- [`apps/api/src/mcp/iwmsRedaction.ts`](apps/api/src/mcp/iwmsRedaction.ts)
- [`apps/api/src/mcp/mcpToolProblem.ts`](apps/api/src/mcp/mcpToolProblem.ts) if the projector is not kept in the redaction module
- [`apps/api/src/mcp/__tests__/iwmsRedaction.test.ts`](apps/api/src/mcp/__tests__/iwmsRedaction.test.ts)
- [`tests/integration/assistant/assistantIwmsRedaction.test.ts`](tests/integration/assistant/assistantIwmsRedaction.test.ts) for AC4 and the AC11 column check

Edit:

- [`apps/api/src/mcp/iwmsReadTool.ts`](apps/api/src/mcp/iwmsReadTool.ts)
- [`apps/api/src/mcp/iwmsWriteTool.ts`](apps/api/src/mcp/iwmsWriteTool.ts) success and replay only
- [`apps/api/src/mcp/getPracticeTool.ts`](apps/api/src/mcp/getPracticeTool.ts)
- [`apps/api/src/mcp/listPracticesTool.ts`](apps/api/src/mcp/listPracticesTool.ts)
- The unit tests named under AC7
- [`apps/api/scripts/assistantCoverageFiles.ts`](apps/api/scripts/assistantCoverageFiles.ts)
- [`apps/api/vitest.integration.config.ts`](apps/api/vitest.integration.config.ts) `assistantTests`
- [`docs/assistant-mcp-operations.md`](docs/assistant-mcp-operations.md)
- [`docs/assistant-mcp-architecture.md`](docs/assistant-mcp-architecture.md)
- The `updocs` copy under `apps/api/content/operator-docs/` that the script writes

Do not edit controllers, `packages/types`, web, definition tools, preview, `problemFields`, idempotency hash, or sanitize.

## Build order

1. Classification, derived removal tree, `redactIwmsBody`, and the write-resource map. Typecheck fails closed before any tool is wired.
2. AC13, AC15, AC5, and the strip-key walk.
3. Reads, then the cap order test (AC6), then AC1, AC2, AC8, AC9, AC10, AC14 for list and get.
4. `get_practice` redaction and problem projection, inside the ruled multipart envelopes (C1), including the BH154P1-2 sibling case. `list_practices` drops `id`.
5. Write success redaction of `composed.body` before the wrapper. Replay redacts only the inner record (BH154P1-1), including `operating_unit_members` and `document` (BH154P1-3). AC3 and AC11. Do not touch `data_hash`, refused results, or outcome-unknown.
6. AC12 table, including the D9 regression (C2) and the partial `get_practice` sibling. AC14 audit regression (BH154P1-4).
7. AC4 HTTP integration.
8. Docs sentence, the two false sentences, `pnpm updocs`.
9. Coverage list and `assistantTests`. Run the commands below.

## Test commands

Unit and typecheck, from the repo:

- `pnpm --filter @quiver/api typecheck`
- `pnpm --filter @quiver/api exec vitest run src/mcp/__tests__/iwmsRedaction.test.ts src/mcp/__tests__/iwmsReadTool.test.ts src/mcp/__tests__/iwmsListCap.test.ts src/mcp/__tests__/iwmsWriteTool.test.ts src/mcp/__tests__/createIwmsRecordTool.test.ts src/mcp/__tests__/getPracticeTool.test.ts src/mcp/__tests__/listPracticesTool.test.ts src/mcp/__tests__/iwmsDeactivateTool.test.ts`

Integration needs MySQL, the same way CI does:

- `pnpm --filter @quiver/api exec vitest run --config vitest.integration.config.ts tests/integration/assistant/assistantIwmsRedaction.test.ts tests/integration/assistant/assistantIwmsMcp.test.ts tests/integration/assistant/assistantIwmsWriteMcp.test.ts tests/integration/assistant/assistantIwmsDeactivate.test.ts`

Docs:

- `pnpm updocs`

The 90% branch floor is [`checkAssistantCoverage.ts`](apps/api/scripts/checkAssistantCoverage.ts) in the API integration job (`ASSISTANT_COVERAGE=1`). Do not add a second threshold. Do not run the sanitize suite for this card.
