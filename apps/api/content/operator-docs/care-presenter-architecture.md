# Arrow Care presenter mode — architecture

> Status: live (QVR-213 base, QVR-225 first real screen). The base ships the presenter, the patient display (the "wall"), the timers, and the session record. It ships built-in test screens (non-production only) and real Care screens registered in `CARE_SCREENS`, starting with `p01-before-testing`. Further real screens are added one registry entry each. The reasoning for the cross-window design is ADR-0020.

Presenter mode lets a provider counsel a patient with two screens. The provider works in the staff app on one screen. A second window on a monitor the patient can see shows only patient-safe content that the provider chooses to show.

## The two windows

| Window                 | Origin                               | What it is                                                                                            |
| ---------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Provider               | The staff app (`app.<zone>`)         | The patient chart, the presenter view with the screen list, previews, provider notes, and controls.   |
| Wall (patient display) | The Care app (`care.<zone>/present`) | A full-window display. It has no staff session, makes no API calls, and writes no storage or history. |

The provider opens the wall with `window.open` straight from the click that starts a session, before any network call, so the browser treats it as a user action. The window has a fixed name, so starting again on the same computer reuses it. A reload never calls `window.open`; see Reload and close. The Care app serves `/present` without the guest router or any guest session.

The two apps need to know each other's origin. The staff app reads `VITE_CARE_APP_ORIGIN`. The Care app reads `VITE_STAFF_APP_ORIGIN`. Local development defaults to the usual dev ports. A deployed build with either value missing fails instead of guessing.

## The message bus

Provider to wall: `pair`, `render`, `neutral`, `ack`, `end`, `close`. Wall to provider: `hello`, `state`, `bye`. Each message carries a version and a one-time pairing nonce, and is validated with the shared schemas in the types package.

- A receiver checks the exact origin, the exact source window, and the schema, in that order. Anything else is ignored.
- A sender names the exact target origin. It never uses a wildcard.
- The wall holds no session, patient, or visit identifier. It holds the nonce and shows a short pairing marker so the operator can match the two windows by eye.
- The wall reports what it is actually showing every two seconds. The provider treats that report, not its own last command, as the truth for the "on the display now" indicator.
- `render` carries a patient-safe view model and the patient label (given name, family name, date of birth). Provider notes are never sent.

## The state machines

All decisions are made by two pure machines in `packages/care-presenter`: `reduceProvider` and `reduceWall`. Each takes an event and the current time and returns the next state and a list of effects. The host component performs the effects: posting messages, calling the API, and writing the reload handles. This makes every timer testable without waiting.

Provider phases: not started, waiting, paired, live, disconnected, ended. Timers (all in `PRESENTER_TIMERS`):

| Rule                                                  | Limit      |
| ----------------------------------------------------- | ---------- |
| A screen change reaches the wall                      | 1 second   |
| Grace after the wall window or the connection is lost | 10 seconds |
| Reconnect window while both windows still exist       | 5 minutes  |
| Waiting for the wall to connect                       | 2 minutes  |
| Paired with nothing shown                             | 15 minutes |
| Live with no provider activity in Quiver              | 60 minutes |
| Visible warning before the inactivity end             | 2 minutes  |
| Provider heartbeat to the server                      | 60 seconds |

Mark confirmed the two-minute wait for a display that never connects on Nov 22, 2026. The other limits were confirmed in spec v0.2.2 Q12.

## Screens

A screen is one `PresentableScreen` in the registry (`CARE_SCREENS`). The contract covers a key, a patient-friendly name and description, a preview model, a patient-safe flag, the appointment types it suits, an order, an on/off switch, provider-only notes, readiness for the patient and visit, a view-model builder, and a rendered body and a not-ready body. A screen may also offer a `dataSource` and a `ProviderTools` component (C14). The provider subscribes to the data source while a session is open. When the live screen's data changes, the wall is sent a new render and no new shown-screens row is written. `ProviderTools` stays on the provider and is never sent to the wall. A screen that is not marked patient-safe, is switched off, or is incomplete cannot be offered. The suggested order follows the visit's appointment type, and the provider can show any screen out of order.

Built-in test screens (`test-a` and its siblings, `test-live`, and `test-display-check`) are offered everywhere except production. They show a per-session label in their body, `Test Session` plus the pairing marker. The label tells two sessions apart by eye. It does not prove that sessions are isolated; isolation is proven by the tests and by the manual check. The wall still draws the patient's name and date of birth around them, as it does for every screen. QVR-213 settled that this matches the spec and is acceptable because test screens are excluded from production.

## The session record

Two tables hold the record: one session row per start, and one row per screen shown. They hold the provider, the patient and visit as ids, the screen keys, readiness, whether it was a test screen, shown and hidden times, and the end reason. They never hold a name, date of birth, or screen content.

- One open session per user per organization, enforced by a unique constraint on `(org_id, active_presenter_user_id)`. A start first sweeps the user's sessions in every organization, so a stale session in another organization cannot lock the user out. A second start in the same organization returns a conflict that names the open session so the provider can end it. A live session in another organization does not block a start; it is not named in a conflict and is closed by the sweep when it goes stale. The conflict slug is empty only when the open session ended between the failed insert and the lookup.
- A same-day rule governs continuing a session across visits. Changing the visit within the same calendar day in the visit location's time zone (America/Chicago when the location has none) keeps the session. A visit on a different day ends the current session with the reason visit change. Today only the visit picker on the presenter view can change the visit. A future Bolt launch or visit route must run the same check before it changes the visit.
- Repeating the live screen does nothing and does not create a second row. Time the wall is not live is not counted. Closing the wall, losing contact past the 10-second grace, or opening another patient closes the open shown-screens row. Coming back live, or returning to the patient, records the same screen again as a new row. The gap between those rows is the pause. Both calls use `POST /presenter-sessions/:slug/screens`. The body is either a shown screen or a hidden marker, and the response screen is null when nothing was open.
- Every handler first sweeps. A session suspended for more than 10 seconds ends as unplanned close. A session with no heartbeat for more than 5 minutes ends as unknown. The audit record for a swept session names the presenter as the actor and the session's own organization as both the actor and effective organization. Its act-as identity is the one stored on the session, not the caller who triggered the sweep.
- A failed start audit closes the new session at once (reason unknown), so no unaudited open session survives. That row stays in the patient's history with the end reason unknown, because the record is never deleted. The history list audit row names the patient.
- Recording a shown screen runs in one transaction that locks the session row, and the provider sends record requests one at a time in command order, so the rows cannot arrive out of order.
- End reasons the browser may report: provider end, provider close, wall closed, visit change, patient change, sign-out, org switch, act-as change, session expired, paired idle timeout, pairing timeout, inactivity timeout, and disconnect timeout. Only the server may record unplanned close, superseded, and unknown. The server also records act-as change when a continuing command's acting-as identity no longer matches the open session.

## API

All routes live on the CDR router under `/api/cdr`, behind the clinical-review guard (`cdr.clinical-review.read` or `bullseye.viewer`) and PHI access. There is no new feature key and no operator variant.

| Route                                      | Purpose                                                               |
| ------------------------------------------ | --------------------------------------------------------------------- |
| `POST /presenter-sessions`                 | Start a session for a patient and visit.                              |
| `GET /presenter-sessions/active`           | The caller's open session, if any.                                    |
| `POST /presenter-sessions/:slug/resume`    | Resume after a reload. Audited.                                       |
| `POST /presenter-sessions/:slug/heartbeat` | The provider is still here. Not audited.                              |
| `POST /presenter-sessions/:slug/screens`   | Record the screen now shown, or that the wall left live. Not audited. |
| `PATCH /presenter-sessions/:slug/visit`    | Change the visit under the same-day rule.                             |
| `POST /presenter-sessions/:slug/suspend`   | The provider tab is going away. Not audited.                          |
| `POST /presenter-sessions/:slug/end`       | End with a reason. Audited.                                           |
| `GET /patients/:slug/presenter-sessions`   | History for a patient, optionally one visit. Audited.                 |

A session that belongs to another user or another organization returns 404, not 403. Starting a session while acting as another user is allowed when the impersonated user holds clinical review or Bullseye and PHI access in the effective organization. The operator owns the session. The session stores who was being acted as. Resume, heartbeat, screen recording, and visit change on an open session must still be that same acting-as identity; a mismatch ends the session as act-as change and returns 404. Ending one is always allowed so teardown can run. Suspend is not checked, so a tab closing can still mark the session. A session slug is an opaque 24-character slug. Audit rows carry numeric ids only.

## Teardown

Unmounting the provider is also a teardown. The staff app's protected route replaces its children with a skeleton or a redirect to sign-in while the session query is loading or has failed, so a failed background refetch unmounts the provider. The cleanup clears the wall, ends the session as session expired, clears the reload handles, and releases the lock.

The open session is ended before the thing that authorizes it changes. A single registry (`endPresenterSessionNow`) is called before sign-out, before starting or stopping act-as, before an organization switch or leaving an organization, and when the sign-in expires. That registry is unchanged when a session is allowed to start under act-as. It is also called inside `resetAllQueries`, the existing cache wipe, so a path that wipes the cache cannot skip it. The wall is told to clear first. The server call has a short timeout and its failure never blocks the teardown, because the server closes an abandoned session on its own.

When the provider moves to another patient while a session is open, the wall goes to its neutral screen at once, nothing can be pushed, and the provider chooses between ending the session and returning to the original patient.

## Reload and close

Closing or reloading the provider tab sends a keep-alive suspend and writes the non-PHI handles (session slug, nonce, marker, and the org context in use) to session storage. On the next load the provider resumes the same session. It does not open a window, because a reload has no click and a popup blocker would stop it. It adopts the existing wall from the first message that comes from the exact Care origin and carries the stored nonce, then pairs. A window with another origin or nonce is ignored. If none arrives within the 10-second grace, the wall is treated as closed and the session ends as wall closed. If the server has already ended the session, the handles are discarded. The handles include the `X-Org-Context` value in use. That is a documented exception (ADR-0020): it is only a request, and the server re-resolves the organization on every call.

## Activity and the inactivity warning

Provider activity is counted across the whole staff app, not only on the presenter view, because a provider who is charting is working. The provider listens for pointer, key, wheel, and touch events on the document, throttled to once a second, and only while a session is open. The two-minute warning is shown by the still-presenting banner on every page, with a button that counts as activity.

## The display window's chrome

The presenter view warns the provider to make the display window full screen. The product cannot enforce it or detect it. The residual risk is written up in ADR-0020.

## Configuration and build

| Variable                | App  | Notes                                                                       |
| ----------------------- | ---- | --------------------------------------------------------------------------- |
| `VITE_CARE_APP_ORIGIN`  | Web  | Set in the test and production workflows. Dev default is the Care dev port. |
| `VITE_STAFF_APP_ORIGIN` | Care | Set in the test and production workflows. Dev default is the web dev port.  |

Test: `app.arwaud.com` and `care.arwaud.com`. Production: `app.arrowaud.io` and `care.arrowaud.io`.

## Arrow Care visit workspace and counseling state spine

One visit-scoped counseling state table (`care_visit_workspace`, unique on `(org_id, cdr_visit_id)`, zero `patient_id` column) stores up to eight clinical counseling JSON sections with independent per-section optimistic concurrency counters (`*_version`). Ownership always resolves through live `cdr_visit` and active `cdr_patient` rows inside the caller's effective organization.

- **Single writer and zero outbound side effects.** All reads and writes go through `careVisitWorkspaceService` and `typeormCareVisitWorkspaceStore`. Writing a section does not call Suno, NOAH, or the background work queue.
- **Endpoints and guards.** `GET` and `PATCH /api/cdr/patients/:patientSlug/visits/:visitSlug/workspace` require `cdr.clinical-review.read` and `requirePhiAccess()` (never `bullseye.viewer`-only). PATCH enforces a 64 KiB body cap before Zod validation, validates against the static `CARE_VISIT_WORKSPACE_SECTION_SCHEMAS` map (returning `400 SECTION_NOT_SHIPPED` for unshipped sections), and returns `409 VERSION_CONFLICT` with `{ sectionKey, currentVersion }` on stale writes or first-write races. Both reads and writes write fail-closed audit rows (`care_visit_workspace.read` and `care_visit_workspace.section_updated`) with non-PHI details only.
- **Rollout gate and Care presenter screens.** `platform.care_visit_workspace` is a DB-only platform setting (no environment-variable override, uncached, fail-closed `false`). When off, the workspace routes return `404` before touching PHI, `StaffPresenterProvider` filters non-test Care screens out of `buildStaffScreenRegistry`, and `POST /api/cdr/presenter-sessions/:slug/screens` derives `isTestScreen` strictly server-side from `CARE_PRESENTER_TEST_SCREEN_KEYS`, refusing non-test screens with `403` (`code: presenter_screen_gate_disabled`) without closing the active session.
- **Staff-side screen data sources.** `StaffPresenterProvider` wraps `PresenterProvider` in the staff app and attaches staff-only `ScreenDataSource` adapters via `buildStaffScreenRegistry`, keeping `packages/care-presenter` and `apps/care` completely free of `@quiver/api-client`.
- **Prior evaluation and medical referral hold carry-forward.** GET hydrates the patient's newest strictly-earlier live evaluation workspace with content (omitted for `other` visits) and walks up to 25 strictly-earlier live visits newest-to-oldest for carried-forward medical referral holds. Unparseable stored JSON sections never break GET: on the current visit the section returns `{ data: null, version, unreadable: true }`; during the prior-visit referral-hold walk, skipped unparseable sections emit a non-PHI warning (`visitSlug`, `sectionKey`, `skippedCount`) and set `priorReferralHoldUnknown: true`, and hitting the 25-visit walk limit without resolving a hold or clearance also sets `priorReferralHoldUnknown: true` so the workspace header displays a non-blocking **Earlier referral status unknown** warning beside the hold slot.
- **Unaided audiogram counseling results and P02 (`p02-unaided-results`).** `GET /api/cdr/patients/:patientSlug/visits/:visitSlug/unaided-results` is strictly read-only behind `cdr.clinical-review.read`, `requirePhiAccess()`, and the `platform.care_visit_workspace` DB gate, writing a fail-closed `cdr_patient_measure.unaided_results_read` audit row on `cdr_patient` with slugs-only `details`. It evaluates unaided air-conduction dB HL points from projected `CdrPatientMeasure` rows only (withholding dB SPL and unknown-unit points without RETSPL conversion, excluding future audiograms on historical visits, and returning `null` 4-frequency PTA when any 500/1000/2000/4000 Hz threshold is missing or `NoResponse`). Severity bands are owned once in `@quiver/types` (`AUDIOGRAM_SEVERITY_BAND_DEFS`) and shared with `@quiver/core-ui`. In `apps/web`, a single client-side `unaidedResultsStore` entry per `(xOrgContext, patientSlug, visitSlug)` owns fetching (with `AbortController` and monotonic sequence gating), bounded polling (15 s up to 20 polls while waiting for today's audiogram), and the ephemeral earlier-audiogram opt-in toggle — shared between `ResultsStepPanel` and P02's staff-injected `ScreenDataSource` and cleared inside `resetAllQueries`. The P02 wall screen (`p02-unaided-results`, `sortOrder: 20` beside `p01-before-testing`) renders strictly through `wall/wallStyles.ts` with a strict five-key wall view model (`readiness`, `score`, `perEarImpact`, `olderResultBanner` month-year only, `footer`), never exposing aided targets, raw thresholds, `"ASI"` jargon, free-text notes, or referral markers.
- **Counseling outcome (`resultsOutcome`) and referral-removal transition rules.** `resultsOutcome` plugs into `CARE_VISIT_WORKSPACE_SECTION_SCHEMAS` and `CARE_VISIT_WORKSPACE_STATUS_EXTRACTORS` with closed per-outcome reason catalogs (requiring a trimmed `summaryNote` for `other` and `other_medical_concern`). `GET .../workspace` exposes `hasLaterVisitTakenPlace` and `capabilities` (never on the unaided-results feed or wall). `PATCH .../workspace` dispatches per-section transition validators through `sectionTransitionRegistry` inside the locked write transaction against the committed previous row: removing a saved `medicalReferral` requires `referralRemovedReason` (`entered_in_error` or `clearance_received`); `entered_in_error` is locked (`400 REFERRAL_ERROR_CORRECTION_LOCKED`) once a later visit has taken place (same-day later start time in `arrived`, `ready`, or `completed`; today later date in `arrived`, `ready`, or `completed`; earlier past calendar date unless `canceled`, `no_show`, `rescheduled`, or `draft`; fail-closed if current visit lacks date/anchor); once recorded, a saved `referralRemovedReason` survives subsequent non-referral edits unless the outcome returns to `medicalReferral`. All clearance and entered-in-error paths on both `resultsOutcome` and `intakeReview` share `referralClearancePolicy.ts`, which refuses clearance or error-removal while an operator is impersonating (`403 REFERRAL_CLEARANCE_FORBIDDEN`, also tightening released `resultsOutcome` clearance under impersonation). Audit `details` on `care_visit_workspace.section_updated` record only slugs, `sectionKey`, `version`, optional `referralTransition` (single closed vocabulary shared across both steps), and optional `clearedPriorHoldVisitSlug` (never outcome values, reasons, or notes).
- **Staff review of intake flags (`intakeReview`) and T10 operator repair.** `intakeReview` registers distinct strict schemas for DB storage (`intakeReviewStoredSectionSchema`, storing numeric real + acted-as actor IDs), PATCH input (`intakeReviewPatchSectionSchema`, rejecting demographic difference fields and extra keys), and GET/PATCH wire output (`intakeReviewWireSectionSchema`, hydrating actor display names with `"Staff member"` fallback and stripping all numeric user IDs). The Intake step reads the visit snapshot exclusively from `GET /api/cdr/patients/:patientSlug/visits/:visitSlug/intake` (which returns `discrepanciesChecked`, `latestSubmittedAt`, and matching `discrepancyRecordValues` from one shared evaluator under existing QVR-221 guards), omits the DSSI-11 screener notice, evaluates the six red-flag concepts fail-closed (`Not available` for unverified or unrecognized answers; never auto-creating a hold), and shares the referral removal prompt, closed reason list, carried-hold clearance label, and 1000-character note control with `resultsOutcome`. Server-side transitions set all timestamps, actor IDs (including `actingAsUserId` when impersonating), and `clearedSource`/`clearedPriorHoldVisitSlug` inside the locked transaction, preserve stored `history` (capped at the 20 most recent events; the audit log holds the full record) and `review` stamps when omitted, and verify any `review.snapshotSlug` + `snapshotVersion` against the same `(org_id, patient_id)` before committing (`400 INVALID_INTAKE_SNAPSHOT`). If stored `intake_review` JSON fails schema parsing (T10), GET returns `{ data: null, version, unreadable: true }`, the workspace header displays **Referral hold status unknown**, and writes to `intakeReview` fail closed with `400 SECTION_UNREADABLE` while all other sections on the visit remain writable. **Operator repair runbook for an unreadable `intakeReview` section:** (1) inspect `audit_log` rows for the workspace slug (`care_visit_workspace.section_updated`) to confirm the last committed hold/review state; (2) under change-controlled break-glass DB access, set `intake_review = NULL` and increment `intake_review_version = intake_review_version + 1` for that `(org_id, cdr_visit_id)` row in `care_visit_workspace`; (3) verify GET returns a clean empty `intakeReview` section and have practice staff re-enter the current review or hold state.

## Tests

- Package: both machines with an injected clock, ordering, the screen filter, the wall's origin and storage rules, and configuration resolution.
- Types: message and request schemas, including rejection of unknown message types.
- API: guard denials (feature, PHI), act-as allowed when the target can open the patient, 404 when acting-as no longer matches an open session, 404 for other users and organizations, conflict on a second session, audit rows with ids only and fail-closed behavior, deduplication, the same-day rule in both time-zone directions, server-only reasons rejected, and lazy finalization with the presenter as actor and the session's stored acting-as.
- Client: every call parses its response with the shared schema.
- Web: the provider against a fake wall window (start, pair, show, end, close, wrong origin or source ignored, exact target origin, reload resume without a window and adoption by nonce, app-wide activity and the inactivity warning, pairing timeout, ordered screen records, per-session test label), teardown on sign-out, org switch, act-as, and expiry, patient change sending the wall to neutral, and the start button and history summary states.
- Manual: the two-window run in the operations page, which a browser cannot be faked into proving.
