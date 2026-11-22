---
name: QVR-213 code R1 fixes
overview: "Fold the QVR-213 code R1 findings (Bob, Blackhat, Flo) into PR 170 on feat/QVR-213-presenter-mode: sanitize map v15 so CI turns green, the act-as teardown gap, the C14 data seam and wall-state correctness, a full provider/view split, a store integration test, and Flo's UX and copy fixes. The plan-only PR is waived per Mark's card comment."
todos:
  - id: sync-master
    content: Merge master after signed map v14 lands; confirm map_version and image-migrations head
    status: pending
  - id: refactor
    content: Pure split of PresenterProvider, PresenterView, reduceProvider; existing tests pass unchanged (Bob 2)
    status: pending
  - id: c14-seam
    content: Add dataSource + ProviderTools contract members; screenDataChanged event; remove test-live key from view (Bob 3)
    status: pending
  - id: wall-correctness
    content: Seq-aware reconcile, WallApp screenFailed on missing screen, throwing-screen and AC-21 DOM+report tests (Bob 5, 6, 7)
    status: pending
  - id: store-integration
    content: "MySQL integration test for typeorm store: unique key, conditional end, dedupe, sweep (Bob 4)"
    status: pending
  - id: actas-teardown
    content: Shared beginActAs helper awaiting presenter teardown; wire UserList + ActAsUserDialog; order test (BH213C-1)
    status: pending
  - id: sanitize-v15
    content: Audit resource domain + codebooks constant scan; map v15 phi entries (incl. generated active_presenter_user_id); regenerate image-migrations + image-safe-columns; README seven generated columns; draft determination row (BH213C-2)
    status: pending
  - id: flo-ux
    content: Next/Prev label+disable, disconnected copy, visit_change end, summary name/badge/visit scope, DOB format, copy fixes (FLO213C-1..6)
    status: pending
  - id: flo-duration
    content: Move patient-change hold into machine (holdWall/releaseWall); recordHidden/recordScreen on leave/return live; screens body union + hideOpenScreen + recordHidden client; tests (FLO213C-5)
    status: pending
  - id: flo-tests
    content: "Tests: in-place re-render without record, banner End/Close, show within 1 s (FLO213C-8)"
    status: pending
  - id: docs
    content: ADR-0020 + care-presenter architecture/ops updates (2-min timeout, C14, durations, Bolt gap); pnpm updocs
    status: pending
  - id: verify
    content: Run unit, integration, typecheck, lint, image-schema check; completeness skill against done bar
    status: pending
isProject: false
---

# QVR-213 code R1 fixes (PR 170)

Baseline: branch `feat/QVR-213-presenter-mode` at `3015bb8b`. The only red CI job is `sanitize integration tests` (image-schema drift). Reviews: Bob 1cb5d2ff (send back), Blackhat 67913fe8 (CHANGES), Flo 84fca24b (accept with fold-ins). Mark waived the plan-only PR (5a714760) and confirmed the 2-minute wait-to-connect timeout.

## 0. Sync first
- Once Mark's signed map v14 is on master, merge master into the branch. Then confirm `map_version: 14` and the head of `image-migrations.json` before touching sanitize files.
- Check that no migration on master also uses timestamp `1745645100137`. If one does, renumber `CarePresenterSessions` after master's head.

## 1. Pure refactor, no behavior change (Bob 2)
Split along the seams Bob listed. Existing tests must pass **unchanged**; run them before and after.
- [apps/web/src/features/presenter/PresenterProvider.tsx](apps/web/src/features/presenter/PresenterProvider.tsx) is 901 lines. Split it into:
  - `wallLink.ts` / `useWallLink`: open, post with exact origin, inbound origin/source/schema trust, adoption after reload.
  - `useServerSession`: start, heartbeat, suspend on pagehide, resume, end with timeout.
  - `sessionLock.ts`: `acquireSessionLock` plus the BroadcastChannel end-request.
  - `storedHandles.ts`: `readStored` / `writeStored`.
  - `usePatientChangeGuard` and `useActivityCapture`.
  - The provider keeps state, dispatch, the effect runner, and the context value.
- [apps/web/src/features/presenter/PresenterView.tsx](apps/web/src/features/presenter/PresenterView.tsx): split into `PresenterStatusPanel` (status, marker, visit, notes), `PresenterScreenList` (preview, badges, show), and `PresenterAlerts` (waiting, disconnected, patient change, visit change, show-anyway).
- [packages/care-presenter/src/providerMachine.ts](packages/care-presenter/src/providerMachine.ts): `reduceProvider` becomes a dispatch table with one handler per event.

```mermaid
flowchart LR
  PresenterProvider --> useWallLink
  PresenterProvider --> useServerSession
  PresenterProvider --> sessionLock
  PresenterProvider --> storedHandles
  PresenterProvider --> usePatientChangeGuard
  PresenterProvider --> useActivityCapture
  PresenterProvider --> reduceProvider
```

## 2. Seam and wall-state correctness (Bob 3, 5, 6, 7)
- **C14 seam:** add two optional contract members to `PresentableScreen` in [packages/care-presenter/src/contract.ts](packages/care-presenter/src/contract.ts):
  - `dataSource?: { subscribe(ctx: { patientSlug; visitSlug }, onData: (data: unknown) => void): () => void }`
  - `ProviderTools?: ComponentType`, provider-only and never sent to the wall.
- The host subscribes for each presentable screen while a session is open.
  - Data changes dispatch a new machine event, `screenDataChanged`.
  - When the changed screen is live, the event emits `sendRender` and no `recordScreen` (AC-09, AC-30).
- `test-live` proves the seam: it uses an in-package test emitter, and its `ProviderTools` button fires that emitter.
- Remove `setScreenData` from the context and remove `live?.key === 'test-live'` from the view. The view then names no screen key.
  - Update the context mock in `PresenterView.test.tsx` to match.
  - Move the AC-09 provider test from `setScreenData` to firing the test emitter. The test then goes through the real seam.
- **Seq reconcile (Bob 7):** move render `seq` into `ProviderState` (`renderSeq`, bumped by each render).
  - In `wallState`, a live wall counts as in sync only when both `screenKey` and `seq` match. Otherwise re-send the render.
  - Add a machine test for a stale `seq`.
- **Wall reports what it draws (Bob 6):** in [packages/care-presenter/src/wall/WallApp.tsx](packages/care-presenter/src/wall/WallApp.tsx), when content is live but `findPresentable` returns null, dispatch `screenFailed` from an effect. Then `wallShowing` matches the DOM.
- **Tests (Bob 5):**
  - Add a test-only registry with a screen whose `Render` throws. The wall must then show `wall-neutral`, with no `wall-patient-label`, and the next `state` report must say neutral.
  - Extend the AC-21 test so it asserts the report and the DOM together: while live, after a failure, and after a switch-off under a live screen.

## 3. Production store integration test (Bob 4)
- New `apps/api/src/__tests__/carePresenter/carePresenterStore.integration.test.ts` runs against MySQL after migrations, using the pattern in `src/__tests__/entities/entity.integration.test.ts`. Register it in the integration shard config if required. It covers:
  - The `(org_id, active_presenter_user_id)` unique key maps to `DuplicateOpenSessionError`, and an ended session frees the slot.
  - The conditional `endSessionIfOpen`: a second end returns false and changes nothing. The service uses that false to skip a second audit, which the existing service test covers.
  - Screen-row dedupe (the same key while its row is open), closing the previous open row, and the new `hideOpenScreen` from FLO213C-5: after a hide, the same key gets a new row.
  - The sweep's suspended-over-10s and silent-over-5min queries.

## 4. Security (Blackhat)
- **BH213C-1:** add one shared helper, `beginActAs(client, userId)`. It awaits `endPresenterSessionNow('acting_as_change')` before `startImpersonation`.
  - Use it in [apps/web/src/components/users/UserList.tsx](apps/web/src/components/users/UserList.tsx) (line 382) and in `ActAsUserDialog.tsx`, so the two callers cannot drift apart.
  - Test in `apps/web/src/__tests__/users/UserList.test.tsx`: Act as from the Users list ends the presenter session with `acting_as_change` before `startImpersonation` is called (order asserted). The test fails against today's code. If `startImpersonation` then fails, the session stays ended, which is the safe direction.
- **BH213C-2 / CI:**
  - Add `care_presenter_session` to `AUDIT_RESOURCE_DOMAINS` in [infra/ops/sanitize/src/remap/codebooks.ts](infra/ops/sanitize/src/remap/codebooks.ts).
  - Extend `codebooks.test.ts` to also scan `*_AUDIT_RESOURCE = '...'` constants. That test would have caught this miss.
  - In [infra/ops/sanitize/classification-map.yaml](infra/ops/sanitize/classification-map.yaml), bump `map_version` to 15 and add every column of both tables with class `phi`:
    - ids, slug, and FKs remapped (`surrogate_int` / `slug`; identifies patient, staff_user, or organization);
    - dates follow the phi bookkeeping rule;
    - `screen_key`, `readiness`, `end_reason`, and `is_test_screen` kept as operational metadata;
    - `care_presenter_session.active_presenter_user_id` is a STORED generated column. Keep it with the note "STORED generated. Never SET." It is derived from `presenter_user_id`, so it follows that remap, and the writer already skips generated columns.
  - Regenerate `image-migrations.json` and `image-safe-columns.json` with `pnpm --filter @quiver/sanitize generate:image-schema`.
  - Add a v15 **draft, unsigned** row to `expert-determination.yaml`.
  - In the sanitize README, update the map-version sentence, and change the list of expression-generated columns from six to seven by adding `care_presenter_session.active_presenter_user_id`.

## 5. Flo fold-ins
- **FLO213C-1:** show "Next: <name>" or "End of list". Disable Next and Previous when `stepScreen` returns null.
- **FLO213C-2:** change the disconnected copy to say the display shows the welcome screen, and show when the session will end (10 s if the wall was closed, 5 min if contact was lost).
- **FLO213C-3:** End from the different-day prompt sends `visit_change` through a new `endForVisitChange`. Record the "future Bolt launch or visit route must run the same check" gap in the architecture doc.
- **FLO213C-4:** fix [apps/web/src/features/presenter/SessionSummary.tsx](apps/web/src/features/presenter/SessionSummary.tsx):
  - show the C1 name from the registry (falling back to the key, marked retired);
  - give Not applicable its own badge;
  - scope the post-end list to `lastEnded.visitSlug`.
- **FLO213C-5:**
  - Show a plain DOB format in `LiveFrame`. Use a string-parsed `YYYY-MM-DD` formatter, so no timezone shift.
  - Pause durations. First move the patient-change hold into the machine. Today it is a host ref (`suppressRenderRef`), so the machine cannot see it.
    - Add the events `holdWall` (a different patient was opened) and `releaseWall` (the provider returned to the patient).
    - Add a `held` flag in `ProviderState`. While it is set, `sendRender` is suppressed.
    - Delete `suppressRenderRef`.
  - Then the machine emits `recordHidden` whenever the wall leaves live:
    - `wallClosed`, or lost contact past the 10 s grace;
    - `holdWall` while live.
  - It emits `recordScreen` for the live key when the wall comes back live: on `recover` to live, and on `releaseWall`. The resumed time becomes a new row, and the gap is no longer counted.
  - Keep the existing route (`POST .../screens`), so the guard hash and the approved-routes list do not change.
    - The body becomes a discriminated union in `@quiver/types`: `{ kind: 'shown', screenKey, readiness, isTestScreen } | { kind: 'hidden' }`.
    - The response `screen` becomes nullable.
    - Add a store method `hideOpenScreen`, implemented in both the TypeORM store and the in-memory fake.
    - Add an api-client method `recordHidden(slug, xOrgContext)`, with an api-client test.
  - Machine tests cover:
    - a hide on disconnect and on hold;
    - a new record on recover and on release;
    - no record when a hold or release happens while not live.
- **FLO213C-6:**
  - The show-anyway copy now depends on the reason (not ready vs. not applicable).
  - In `PatientChangeDialog`, change "gone blank" to "welcome screen".
- **FLO213C-8:** add three tests:
  - in-place re-render with no new shown record;
  - the banner's End and "End and close display" actions;
  - a show reaches the wall DOM within 1 s, using a fake clock.

## 6. Docs
- Update ADR-0020 and `docs/care-presenter-architecture.md` / `-operations.md`:
  - the 2-minute wait-to-connect timeout, confirmed by Mark on Nov 22, 2026;
  - the C14 `dataSource` / `ProviderTools` members;
  - the duration-pause semantics;
  - the Bolt-launch gap.
- Then run `pnpm updocs`.

## 7. Verify
- Run `care-presenter`, web presenter, and API presenter unit tests, the new integration test, typecheck and lint, and `generate:image-schema -- --check` locally.
- Run the quiver-completeness skill against the done bar.

## Mark-owned (not done by the agent)
- Sign the v15 determination row.
- Run the two-window manual check on test and post non-PHI evidence (FLO213C-7).
- Push and run the R2 delta with Bob, Blackhat, and Flo.
- The agent does not move the card. At session end the agent drafts a Linear comment and shows it to Mark before posting.