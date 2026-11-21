# QVR-120 Support lists: per-row pending state for Run now, Pause, and Duplicate

Plan only. This is the single-PR path. This commit adds this file and nothing else. Later implementation commits land on this same pull request after Bob and Blackhat clear the plan. Those commits do not edit or delete this file.

Checked against master `6fca891229c91fac6a1592de67054eef8fdb5820` (merge of pull request #73). Line cites were read on that commit. The card's cites were read at `baaaeb88`. `git diff baaaeb88 HEAD` is empty for every file cited below, so those line numbers have not drifted.

There is no `docs/research/QVR-120.md` and no earlier QVR-120 plan on this commit. The spec is the card copy with `updatedAt` `2026-10-30T00:50:54.923Z`. If a research brief or a merged plan appears and disagrees with this file, stop and ask. Do not pick one silently.

No reviewer verdicts and no LeBron decisions were attached to this run.

No official clinical reference data is involved. No PHI in the fixtures below.

## Left to a human

The card copy has no step that starts with "Human step:". None are skipped.

Merging this pull request stays with Mark. This plan does not merge, approve, or tag.

## Open questions

None blocking.

## Drift from `baaaeb88`

No drift. The files below are byte-identical between `baaaeb88` and `6fca891229c91fac6a1592de67054eef8fdb5820`.

| Card cite at `baaaeb88` | On this SHA | Result |
| --- | --- | --- |
| `apps/web/src/routes/marketing/lists/index.tsx` L19, L79, L82, L92, L105 | Same lines | No drift. Shared `run` / `pause` / `duplicate` hooks and `isPending` disables are still those lines. |
| `apps/web/src/hooks/useMarketingSupportLists.ts` L190–200 | Same lines | No drift. `useRunSavedMarketingSupportList` is still one `useMutation`. |
| `marketingSupportListController.run` L308–335 | Same lines | No drift. |
| `marketingSupportListService.run` L430–536 | Same lines | No drift. One `requireList(orgId, slug)`, one transaction, one run row. |

## Decision ledger

| Id | Decision | Where it is locked |
| --- | --- | --- |
| D1 | Give each index row its own component and its own three mutations. Do not compare `mutation.variables` to the row slug. Do not keep a page-level set of in-flight slugs. | Card fix options. Rules of Hooks. D2 and D3. |
| D2 | `MarketingSupportListRow` calls the existing `useRunSavedMarketingSupportList`, `usePauseMarketingSupportList`, and `useDuplicateMarketingSupportList`. No new hook and no edit to `useMarketingSupportLists.ts`. | Those hooks are already one `useMutation` each (`useMarketingSupportLists.ts` L161–173, L175–188, L190–200). |
| D3 | Disabled predicates stay the ones on the page today, read from that row's mutation. Run now: `status !== 'active' \|\| run.isPending`. Pause: `status === 'paused' \|\| pause.isPending`. Duplicate: `duplicate.isPending`. Button labels stay `Run now`, `Pause`, and `Duplicate`. | `index.tsx` L79, L92, L105. AC1 allows disable as the pending signal. |
| D4 | Toasts stay in the row click handler, one success or one error per click. Do not also toast inside `onSuccess`. Copy stays `Run finished`, `Paused`, and `Duplicated as a draft`. The error toast is `e.message`. | `index.tsx` L83–84, L96–97, L109–110. AC2. |
| D5 | Query invalidation stays as the hooks write it today. Run still calls `invalidateMarketingList` with the mutated slug. That refreshes the index query (where `lastRunAt` and the counts live) and list A's run-history query. It does not invalidate list B's runs, detail, or memberships. | AC2. `useMarketingSupportLists.ts` L111–133 and L196–198. `queryKeys.ts` L1–5 and L38–43. `index.tsx` L63–65. Operations page L14 and L20. |
| D6 | No API, schema, client-method, guard, or audit change. AC5 is a new HTTP regression test of the current server. The controller and service are not edited. | Card: web only. `marketing.ts` L27. `controller` L308–335. `service.run` L430–536. |
| D7 | No feature flag. A flag that kept the shared `isPending` would keep the bug. | Bugfix of the index, not a new capability. |
| D8 | One sentence on the operations page, then `pnpm updocs`. No architecture edit. Do not hand-edit `apps/api/content/operator-docs/`. | Done bar. Manifest lists the operations page (`operatorDocs/manifest.ts` L221–223). |
| D9 | The editor's Run now stays as it is. That page is one list and already has its own mutation. | Out of scope. `editor.tsx` L403 and L713. The file is 1,475 lines. |
| D10 | Deploy the web app only. Do not ship an API image for this change. No migration and no backfill. | D6. Deploy section. |

## Why this option

The page creates `run`, `pause`, and `duplicate` once, outside `items.map` (`index.tsx` L17–19). Every row then reads that shared `isPending` (`L79`, `L92`, `L105`). The click already sends only `row.slug` (`L82`, `L95`, `L108`). The server looks up that one slug (`marketingSupportListService.ts` L439) and writes one run row (`L450–462`). The wrong part is the shared flag.

`useMutation` keeps one `isPending` and one `variables` for the hook instance (`useMarketingSupportLists.ts` L190–200). Comparing `variables` to `row.slug` fixes a single click, and then loses the first row if a second row is clicked before the first request settles: `variables` becomes the second slug and the first button enables while its request is still in flight. An in-flight set on the page is a second pending store next to `isPending`, and it has to be cleared on resolve, reject, and throw.

The hooks cannot be called inside `items.map`. A child component is the way to get one mutation state per row. Each row's `isPending` is then that row's, including when two rows are clicked before either request finishes. The route keeps the list query and the loading, empty, and error branches (`index.tsx` L21–28 and L46–53). The row owns the three buttons.

`useMarketingSupportLists.ts` is 295 lines and stays unchanged. `index.tsx` is 122 lines and gets smaller. The new row component stays under 300 lines, and each click handler stays under 60.

## Units

| Unit | File | Owns |
| --- | --- | --- |
| Route | `apps/web/src/routes/marketing/lists/index.tsx` | List query, loading, empty, error, and the `items.map` that renders one row. No mutation hooks. |
| Row | `apps/web/src/routes/marketing/lists/MarketingSupportListRow.tsx` (new) | The three existing hooks, the three disabled predicates (D3), and the one toast per click (D4). Prop type is `MarketingSupportListSummary` from `@quiver/types`. |
| Hooks | `apps/web/src/hooks/useMarketingSupportLists.ts` | Unchanged. Still the only place that invalidates marketing list queries. |
| Index test | `apps/web/src/routes/marketing/lists/index.pending.test.tsx` (new) | AC1, AC2, AC3, AC4, AC6, through the real route. |
| Run regression | `apps/api/src/routes/__tests__/marketingSupportListRun.oneList.test.ts` (new) | AC5, through `createMarketingRouter`. |
| Operator copy | `docs/marketing-support-lists-operations.md` | One sentence, then `pnpm updocs`. |

Do not add the HTTP test to `handoffAndScan.test.ts` (1,351 lines). Do not edit `editor.tsx` (1,475 lines), `marketingSupportListController.ts` (650 lines), or `marketingSupportListService.ts` (751 lines).

## Behavior

### Index route

`App.tsx` L350–352 mounts `MarketingSupportListsRoute` at `/marketing/lists` behind `RequirePhiAccess` and `RequireFeatureLayout` for `marketing.support_lists`. The nav entry is `navRegistry.tsx` L279–282. This plan does not change that mount.

`MarketingSupportListsRoute` still calls `useMarketingSupportLists` only. For each item it renders `MarketingSupportListRow`. The Open link stays a link to `/marketing/lists/${row.slug}` and stays enabled.

`MarketingSupportListRow` calls the three hooks once per row. Click handlers stay the ones on the page today:

- Run now calls `run.mutateAsync(row.slug)`, then `toast.success('Run finished')`, or `toast.error(e.message)` on rejection.
- Pause calls `pause.mutateAsync(row.slug)`, then `toast.success('Paused')`, or `toast.error(e.message)`.
- Duplicate calls `duplicate.mutateAsync(row.slug)`, then `toast.success('Duplicated as a draft')`, or `toast.error(e.message)`.

The hook implementations stay:

- Run posts `client.marketingSupportLists.run(slug, undefined, header)` (`useMarketingSupportLists.ts` L195).
- Pause patches `{ status: 'paused' }` through `client.marketingSupportLists.update` (`L180–181`).
- Duplicate calls `client.marketingSupportLists.duplicate(slug, header)` (`L166`).

`header` is still `useOrgContext().xOrgContext`. This page does not read `X-Org-Context` itself. On `/marketing/lists`, `useOrgContext` returns no header (`useOrgContext.ts` L38–51) unless a clinical-practice provider supplies one. The test must not mount that provider.

### What refreshes when a run finishes

`useRunSavedMarketingSupportList`'s `onSuccess` already passes the mutated slug to `invalidateMarketingList` (`L196–198`). That invalidates:

- the org index key `['marketing', 'support-lists', orgSlug, xOrgContext]` (`queryKeys.ts` L1–5), which is what the index row renders, including `lastRunAt` (`index.tsx` L63–65)
- detail, memberships, runs, deliveries, and downloads for that slug only (`useMarketingSupportLists.ts` L116–133)

The runs key includes the slug (`queryKeys.ts` L38–43), so list B's run history is not invalidated. TanStack Query refetches active queries. The index observes the list query, so the index refetches and list A's counts and `lastRunAt` update. An open run-history query for A refetches. An open run-history query for B does not.

The index has no per-list query. Refreshing A's row on this page is the index refetch. The operations page already says Run now from the index uses the saved document (L14) and that Run now refreshes the list counts on screen (L20). This plan does not narrow that index refetch into a one-row cache patch.

Pause and Duplicate keep their current `onSuccess`, which invalidates the index query only (`L167–171` and `L182–186`). AC3 is the pending flag, not a new refresh scope.

### Server, unchanged

`POST /api/marketing/support-lists/:slug/run` is `marketing.ts` L27, mounted at `/api/marketing` by `app.ts` L408. The router applies `requireFeature(dataSource, 'marketing.support_lists')` and `requirePhiAccess()` to every path (`marketing.ts` L13–17). `run` (`controller` L308–335) parses `marketingSupportListRunRequestSchema` (an optional `evaluationAt`, and `{}` is valid) and calls `service.run(effectiveOrgId, slug, userId, evaluationAt)` once. The service loads that slug (`L439`), refuses a list that is not `active` (`L440–442`), and inside one transaction creates one `MarketingSupportListRun` for that list's id (`L447–462`). There is no loop over the org's other lists.

`evaluateList` returns without a patient scan when the criteria cannot name a visit or a device (`L230–240` and `L257–259`). `{ version: 1, all: [] }` is a valid `marketingSupportListCriteriaSchema` and takes that path. AC5 uses that so the test writes one run row and no membership, and so it does not need patients or clinical reference data.

The index click handler discards the run body (`index.tsx` L81–84). It does not render the preview sample. Audit details stay `listSlug`, `runSlug`, `matchCount`, and `newHitCount` (`controller` L325–330).

## Tests

Fixtures use the literal slugs `lista` and `listb`, names `List A` and `List B`, and org slug `practiceorg`. No patient name, date of birth, or contact field. Do not read `_sandbox/` or `_localdata/`. Do not assert an imported constant. Expected button labels, toast strings, slugs, and counts below are literals.

Mock the API client (`useApiClient`), which is the network boundary, and `sonner`. Do not mock `@/hooks/useMarketingSupportLists`. Render the real route:

```tsx
<QueryClientProvider client={queryClient}>
  <MemoryRouter initialEntries={['/marketing/lists']}>
    <Routes>
      <Route path="/marketing/lists" element={<MarketingSupportListsRoute />} />
    </Routes>
  </MemoryRouter>
</QueryClientProvider>
```

That is the same path `App.tsx` L352 registers. Stub `client.auth.currentSession` so `useActiveOrgSlug` resolves to `practiceorg` (`useSession.ts` L9–15, `useActiveOrgSlug.ts` L4–6). Stub `marketingSupportLists.list`, `run`, `update`, `duplicate`, and `listRuns`. Leave `xOrgContext` unset.

In the same `QueryClient`, mount two callers of the real `useMarketingSupportListRuns`, one for `lista` and one for `listb`, so those run-history queries are active the way the editor's runs list is. They exist so AC2 can see which history refetches. They are not a second product screen.

`list` returns two active rows. List A starts at `1` member and List B at `2`. `run`, `update`, and `duplicate` each return a promise the test holds open, then resolves or rejects. `listRuns` resolves `{ items: [] }`.

| Id | Entry | Assert | Change that turns it red |
| --- | --- | --- | --- |
| QVR-120-AC1 | The route above. Click List A's `Run now` and leave `run` unresolved. | A's `Run now` is disabled. B's `Run now` is enabled. A's `Pause` and `Duplicate` stay enabled. | Move the three hooks back to `MarketingSupportListsRoute` and restore `disabled={row.status !== 'active' \|\| run.isPending}` (`index.tsx` L79). B's `Run now` disables. |
| QVR-120-AC2 | Same route. Resolve A's `run`. Then a second case: reject A's `run` with `new Error('run failed')`. | On resolve: A's `Run now` is enabled again. The row text for A changes from `1 members` to `4 members` (second `list()` payload). B stays `2 members`. `toast.success` was called once, with `Run finished`. `listRuns` was called again for `lista` and not again for `listb`. On reject: A's `Run now` is enabled, `toast.error` was called once with `run failed`, and `toast.success` was not called. | Toast from both the click handler and `onSuccess`, or invalidate runs with the prefix `['marketing', 'support-list-runs']` and no slug. A second toast, or a further `listRuns('listb')`, fails the test. |
| QVR-120-AC3 | Same route. Hold `update` unresolved and click A's `Pause`. Separate case: hold `duplicate` unresolved and click A's `Duplicate`. | While pause is in flight, A's `Pause` is disabled and B's `Pause` is enabled. A's `Run now` stays enabled. `update` was called once, with `lista` and `{ status: 'paused' }`. While duplicate is in flight, A's `Duplicate` is disabled and B's `Duplicate` is enabled. `duplicate` was called once, with `lista`. After each settles, the clicked button is enabled and the matching toast fired once (`Paused`, or `Duplicated as a draft`). | Restore `pause.isPending` (`index.tsx` L92) or `duplicate.isPending` (`L105`) from the page-level hooks. B's matching button disables. |
| QVR-120-AC4 | Same route and the same held `run` as AC1. | `run` was called once. The first argument is `lista`. It was not called with `listb`. | The red change for AC1, or a click handler that calls `run` for every active row. A second call, or a call with `listb`, fails the test. |
| QVR-120-AC5 | `supertest` `POST /api/marketing/support-lists/lista/run` with body `{}` against an Express app that mounts `createMarketingRouter` at `/api/marketing` (`app.ts` L408, `marketing.ts` L27). Principal has `canAccessPhi: true` and `effectiveOrgId` 7. Mock `resolveEffectiveFeatures` so `marketing.support_lists` is granted, the same way `handoffAndScan.test.ts` L55–60 and L1215–1223 do. Attach a no-op `req.audit.log`. | Status 201. The run table contains the pre-seeded B run plus exactly one new run, and that new run's `listId` is A's id (`1`). B still has exactly one run, the pre-seeded row, unchanged. B's membership row is unchanged. | `service.run` loops every active list in the org instead of `requireList(orgId, slug)` (`L439`). A second new run, or a change to B's membership, fails the test. |
| QVR-120-AC6 | Same route. While A's `run` is unresolved, read every row's three buttons. | Only A's `Run now` is disabled. A's `Pause`, A's `Duplicate`, and all three of B's buttons are enabled. | Put the page-level `run.isPending`, `pause.isPending`, or `duplicate.isPending` into any row `disabled` expression. Another button on A, or any button on B, disables and the test fails. |

AC5 locks the server. It is already green against today's `service.run`. Reverting the web fix does not turn it red. Reverting the web fix turns AC1, AC3, AC4, and AC6 red. That is the proof the card asks for on the display bug (R10.1). AC5 turns red if a later change fans the run out to every list in the org.

AC5's in-memory `DataSource` has to honor `find` / `findOne` `where` for `orgId`, `slug`, `listId`, and `deactivatedAt: IsNull()`, because `requireList` uses that (`L206`). A double that returns the first list for every `findOne` is not this test (R10.4). `service.run` saves the run with `manager.getRepository(MarketingSupportListRun)` inside `dataSource.transaction` (`L447–450`). The transaction manager must implement `getRepository` and file the run on the run table. Do not copy `handoffAndScan.test.ts` L233–244: that `save` drops non-delivery rows onto the membership table and does not implement `manager.getRepository`. Seed no `CdrPatient` rows so `assertMarketingScanCeiling` (`loadCandidateGraphs.ts` L171–183) sees a count of 0. Seed one membership on B (`listId` 2) and one run on B so "unchanged" is visible. Criteria on both lists are `{ version: 1, all: [] }`.

Also assert, in the index test, that a paused list's `Run now` is disabled before any click. That is the existing `status !== 'active'` check (D3). Dropping it enables the paused button and fails this assertion. It is not a seventh acceptance criterion.

The new row file and the new test files are the coverage surface. Cover the row's three success paths, the run error path, and the disabled predicates (R10.3 as a target on the new file; R10.1 is the bar that matters).

## Copy

Add this sentence at the end of item 6 under "Building a list" in `docs/marketing-support-lists-operations.md` (item 6 is L14):

> On the list index, Run now, Pause, and Duplicate show a busy state only on the row you clicked. The other rows stay usable.

Then run `pnpm updocs`. Do not hand-edit `apps/api/content/operator-docs/`.

## Attack surface

No new route, no guard change, no session change, and no new field in the run response. Staff run stays behind `requireFeature` and `requirePhiAccess` (`marketing.ts` L13–17). `marketingGuards.test.ts` L12–16 already fails if that `r.use(feature, phi)` line is removed. This plan does not add a second runtime denial test for `POST .../run`; the guard source test covers the router, and the handler is not edited.

`canAccessPhi === false` still gets 403 from `requirePhiAccess` before `service.run` (`withinOrg.ts` L55–74). The web change does not read or render the run body.

Fixtures are synthetic slugs and list names. The AC5 criteria do not scan patients, so the 201 body has an empty preview sample. Audit `details` stay the four fields already written at `controller` L325–330. No patient name or date of birth.

Org context is unchanged. The row does not read `X-Org-Context`. Query keys still include `orgSlug` and `xOrgContext` from the existing scope hook (`useMarketingSupportLists.ts` L18–22).

## Deploy

Web only. No API image, no migration, no backfill, and no client contract change.

The new web calls the same `POST /api/marketing/support-lists/:slug/run`, the same pause `PATCH`, and the same duplicate `POST` that the deployed API already serves. The web tolerates the current API. The API does not remove a field.

If the web deploy stops halfway, some browsers still have the old bundle and some have the new one. Both send one slug. The old bundle still disables every row until that one request finishes. The new bundle disables the clicked row. Nothing is migrated, so there is nothing to roll forward or back on the database. The API process is not restarted for this change.

There is no flag to leave off. The old pending behavior is the bug (D7).

## Rules this plan is following

R0.1 and R0.6: the smallest correct pending scope is one mutation instance per row, and the tests ship with the fix. R3.7: do not add code to `editor.tsx`, the controller, the service, or `handoffAndScan.test.ts`. R10.1 and R10.2: the index tests enter through `/marketing/lists` and fail if the shared `isPending` returns. R10.7: inline synthetic fixtures, no locale-formatted date assertion. R9.11: the rules above are the ones this change is exercising. No new lint allowlist.
