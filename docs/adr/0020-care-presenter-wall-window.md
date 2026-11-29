# ADR-0020 — The patient display is a separate Care-origin window, fed by messages from the provider

**Status:** Accepted  
**Date:** 2026-11-22  
**Deciders:** mark.gidman@aa

## Context

Presenter mode (QVR-213) lets a provider counsel a patient with two screens: the provider works on the staff app, and a second window on a monitor the patient can see shows only patient-safe content. The first build is screen-agnostic. It ships the presenter, the wall, the timers, and the session record, with built-in test screens and an empty list of real screens.

The wall must hold no more than it shows. Anything the wall window can read, a person standing in front of it can read, and anything it stores outlives the visit. Three designs were weighed.

1. **A guest session for the wall.** The guest plane (ADR-0003) exists for people who are not staff. But a guest session is minted for a patient-facing workflow packet, carries its own cookie, and is bound to one visit. Using it here would mean minting a guest identity for every counseling session and giving the wall an API surface. It would also mix a staff-started flow into a plane whose whole point is that it has no staff principal.
2. **A staff-origin route in a second window.** Simple, but the window would share the staff cookie, local storage, and query cache with the provider's tab. A patient-facing window would sit one script injection away from the whole staff session.
3. **A window on the Care origin that the provider drives with messages.** The wall is served from the Care app, which has no staff session and no staff cookie, and it never calls the API.

## Decision

**Option 3.** The provider opens the wall with `window.open` from the click that starts the session. The window is named, so a second start on the same computer reuses it. It is served from the Care origin at `/present`, while the provider runs on the staff origin, so the two windows are cross-origin by design.

**Push only, local only.** The provider sends the wall small messages (`pair`, `render`, `neutral`, `ack`, `end`, `close`) with `postMessage`. The wall answers with `hello`, `state`, and `bye`. Nothing travels through the server. The wall never calls the API, never reads a cookie, and writes no local storage, session storage, or history entry.

**Both sides check everything.** A receiver accepts a message only when its origin equals the configured peer origin exactly, its source is the window it expects, and the body passes the shared schema in the types package. A sender names the exact target origin and never uses a wildcard. An unrelated tab, an embedded frame, or a navigated-away wall gets nothing. The wall holds no session, patient, or visit identifier. It holds a one-time pairing nonce, and the provider shows a short marker the operator can compare by eye. The marker is a visual check, not a secret.

**Patient content is pushed, not fetched.** Each screen builds a patient-safe view model on the provider side. The wall draws that model and the patient's name and date of birth as a label around it. A screen must be marked patient-safe before it can be offered. Provider notes never leave the provider window. A screen may subscribe the provider to its own data (C14). A change re-renders the live screen in place. The screen's provider-only tools stay on the provider and are never part of a wall message.

**Shown time pauses while the wall is not live.** Closing the wall, losing contact past the grace, or opening another patient closes the open shown-screens row. The same screen is recorded again when the wall is live once more. The gap is not counted.

**One open session per user.** A database constraint allows one open session for a user in an organization, and a start first closes any stale session the same user holds in any other organization, so a user is never locked out by a session they cannot see from the organization they are in. A second live start is refused with a conflict, and the provider is offered a way to end the open one. The browser also takes a Web Lock so two tabs on one computer cannot both run a session.

**The wall clears before the sign-in goes away.** Sign-out, an organization switch, a practice change, a start or stop of act-as, and an expired sign-in all end the open session first. The wall is told to clear before the server is called, so the patient window never waits on the network. Starting a session under act-as is allowed when the impersonated user could open that patient. Ending one is always allowed.

**The server finalizes what the browser cannot.** Every session handler first closes sessions that have been suspended for more than ten seconds (a closed tab) or silent for more than five minutes (a crash or a lid closed). Those rows end as unplanned close and unknown, and the audit record names the presenter as the actor in the session's own organization. The act-as identity on that row is the one stored on the session, not the caller who triggered the sweep. The row's effective org is the session's org too, through an `effectiveOrgId` override on the audit event (identity architecture section 8.2), so the audit of the org where the session ran shows it ending and the audit of the org the caller was in does not hold the other org's ids.

**A display that never connects gives up.** A session waiting for the wall for more than two minutes closes the window and ends as a pairing timeout. Mark confirmed the two-minute wait on Nov 22, 2026.

**Audit is fail-closed on start.** If the start audit row cannot be written, the new session is closed at once with the end reason unknown, so no open, unaudited session survives the failed call.

**The test screens' own label is a per-session code.** Test screens show `Test Session` plus the pairing marker in their body, so two sessions can be told apart by eye. The wall also draws the real patient's name and date of birth around every screen, test screens included, because the wall cannot tell a test screen from a real one. The spec described test screens as using test patient data. Showing a real name and date of birth on a test screen in the test environment is open for a ruling by Blackhat, and if the ruling is no, the provider sends a fixed test label instead of the patient's for test screens.

**No new feature key.** Presenter mode is a core platform capability. It follows the existing clinical-review guard (`cdr.clinical-review.read` or `bullseye.viewer`) plus PHI access. A user who can open the patient can start a display for that patient.

## Consequences

- The two hostnames must be configured: the staff app needs the Care origin, and Care needs the staff origin. A deployed build with either missing fails to build or start instead of guessing. The values are build-time variables set in the test and production workflows.
- The Care origin must not send a `Cross-Origin-Opener-Policy: same-origin` header on `/present`, and the staff app must not send one either. See below.
- A provider reload does not lose the session. The provider keeps its non-PHI handles in session storage and resumes the same session. A reload cannot reopen a window without a click, and a popup blocker would drop it, so the reloaded provider does not call `window.open`. It adopts the existing wall window from the first message it sends that comes from the exact Care origin, carries the stored nonce, and passes the schema. A window with another origin, another nonce, or no nonce is ignored. If no such message arrives within the 10-second grace, the wall window is treated as closed and the session ends (AC-47), not as lost contact with a 5-minute recovery (AC-59).
- **Unmounting the provider ends the session.** `ProtectedRoute` replaces its children with a skeleton or a redirect to sign-in when the session query is loading or fails, which unmounts the provider. That is a sign-out for this purpose. The provider's unmount cleanup tells the wall to clear, ends the session with the reason session expired, clears the reload handles, and releases the one-session lock, so the next mount can start again.
- **Documented exception: the organization context is kept in session storage.** The handles include the `X-Org-Context` value in use, so a resume is sent for the same practice. The value is only a request to switch. The server binds the effective organization through the cross-org resolver on every call, and a resume for a session that does not belong to that organization returns 404. It is not a credential and grants nothing by being replayed. It is cleared when the session ends and by the cache reset.
- Adding `Cross-Origin-Opener-Policy: same-origin` to either app would sever the opener relationship, so the wall could never pair and a reload could not adopt its window. `same-origin-allow-popups` on the staff app is the most that is safe. Neither app sets one today.
- An existing wall window that was opened by a different tab cannot be paired from this tab. The provider must close that old display window. This is documented in the operations page.
- Presenter sessions are a metadata record: who, which patient, which visit, which screens, and for how long. They hold no names, dates of birth, or screen content. Heartbeats, screen records, and suspends are not audited. They carry no PHI and would drown the audit log. Start, resume, end, and list are audited, and an audit write failure on start or resume fails the call closed.
- Test screens are offered everywhere except production (the spec leaves their production handling to the owner). Dropping that exception is a one-line change in the screen filter.
- **Residual risk: the display window's chrome (Flo-12).** The wall is an ordinary browser window. The browser cannot be made to go full screen without a gesture inside that window, and the provider cannot detect whether it is. A window that is not full screen shows the patient the browser's address bar and any tabs the operator added to it. The address shows the Care address and no patient or session identifier, and the page sets no patient-bearing title. Operating-system notifications and another app dragged onto the same monitor are outside the page's control. Mitigations are the full-screen warning on the presenter view, the operations page, and the manual check. Nothing in the product enforces it. This is accepted for the base and should be reviewed when real screens carry clinical content.
- If the staff and Care apps ever move to one origin, this design should be revisited. A same-origin wall would share storage with the provider, and the isolation above would be gone.
