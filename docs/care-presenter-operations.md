# Arrow Care presenter mode — operations

This page is for operators and clinic leads. It covers what a provider sees, what the system does on its own, how to check a deployment, and what to try when something does not work.

## Who can use it

There is no separate switch. A user who can open a patient in clinical review (the Clinical data or Bullseye grant, with PHI access) can start a display for that patient. Presenter mode is hidden when the build has no screens turned on. An operator acting as another user can start a display only when that user could open the patient themselves. The session history names both people. Starting, stopping, or changing who is being acted as still ends and clears the display.

## Starting a display

1. Open a patient in **Clinical data**.
2. Choose the visit to present. It defaults to today's visit, then the most recent one.
3. Press **Start display**. A second window opens. Move it to the patient's monitor and make it full screen. A window that is not full screen can show the patient your browser's address bar and tabs, and the presenter view reminds you of this. Turn off notifications that could pop up on that monitor.
4. The presenter view lists the screens. Each has a preview, a Ready, Not ready, or Not applicable badge, and a note when it is not meant for this visit type. Pressing **Show** puts a screen on the display. **Next** and **Previous** follow the suggested order. Provider notes appear on the provider's screen only.
5. The display shows a short pairing code while it waits. The presenter view shows the same code. If the two match, the windows are paired.
6. **End session** leaves the display on its neutral screen. **End and close display** also closes the window.

The browser may block the window the first time. Allow pop-ups for the staff app and press **Start display** again.

## What the system does on its own

| Situation                                                                                                     | What happens                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Provider opens another patient                                                                                | The display goes neutral at once. The provider ends the session or goes back.                                                                            |
| The provider signs out, switches organization, starts or stops acting as another user, or the sign-in expires | The display clears first, then the session ends.                                                                                                         |
| The display window is closed by hand                                                                          | After 10 seconds the session ends. The provider can reopen the window sooner.                                                                            |
| The connection between the windows is lost                                                                    | The display goes neutral after 10 seconds. The provider has 5 minutes to reconnect.                                                                      |
| The display window never connects                                                                             | After 2 minutes the window closes and the session ends. Mark confirmed this wait on Nov 22, 2026.                                                        |
| The display is on its welcome screen (the window was closed, contact was lost, or another patient was opened) | Time on that screen is not counted. The same screen is recorded again when it comes back.                                                                |
| Paired with nothing shown                                                                                     | Ends after 15 minutes.                                                                                                                                   |
| Live with no provider activity anywhere in Quiver                                                             | A warning appears on any page at 58 minutes. The session ends at 60 minutes.                                                                             |
| The provider's tab is closed or the computer sleeps                                                           | The server ends the session (10 seconds after a closed tab, 5 minutes without a heartbeat).                                                              |
| The provider reloads the tab                                                                                  | The same session resumes and the display pairs again, without opening a new window. If the display window was closed, the session ends after 10 seconds. |
| The staff app loses its sign-in (for example a failed session check sends the provider to the sign-in page)   | The display clears and the session ends. Sign in and start again.                                                                                        |
| A second session is started                                                                                   | One open session per user. The provider is offered a way to end the open one. A stale session in another organization is closed first.                   |
| A second window on the same computer                                                                          | One session per computer. The provider can ask the other window to end its session.                                                                      |

The visit can be changed during a session while it stays on the same day in the visit location's time zone. Choosing a visit on a different day ends the session. Today that check runs from the visit picker on the presenter view. A future way of opening a visit, including a Bolt launch, has to run the same check.

## History

The patient page shows **Display sessions**: when each session ran, who presented, which screens were shown and for how long, whether each was ready, and why the session ended. Test screens are marked. The list holds no patient content and no screen content. Viewing it is audited.

## Audit

Start, resume, end, and the history list write audit rows with numeric ids only. A session the server ends for a user who is now working in another organization is audited in the organization where the session ran. Heartbeats, screen records, and suspends are not audited, because they carry no PHI and would crowd the log. If the audit write fails when a session starts, the call fails and the new session is closed at once. If it fails when a session resumes, the call fails. If it fails when the server ends stale sessions, the sessions are already ended and the call returns an error.

## Deploying

Two build-time values must be set, and a deployed build fails without them:

- The staff app needs the Care app's origin (`VITE_CARE_APP_ORIGIN`).
- The Care app needs the staff app's origin (`VITE_STAFF_APP_ORIGIN`).

The test and production release workflows set both. Test uses `app.arwaud.com` and `care.arwaud.com`. Production uses `app.arrowaud.io` and `care.arrowaud.io`. Do not add a `Cross-Origin-Opener-Policy: same-origin` header to either app. It would stop the two windows from pairing.

Test screens are offered in test and development and are not offered in production. With real screens turned on in `CARE_SCREENS` (`p01-before-testing` and `p02-unaided-results`), eligible clinical users see **Start display** in production while test screens stay hidden; Care screens require `platform.care_visit_workspace` to be enabled.

The change adds two tables and one migration. Run the migration through the normal release.

## Manual check: two windows

Run this on the test environment after a release that touches presenter mode or the Care app. A browser cannot be faked into proving it.

1. Sign in on the staff app and open a patient with a visit today. Press **Start display**. Confirm a second window opens on the Care origin and shows a pairing code, and that the presenter view shows the same code.
2. Move the display to a second monitor. Show a test screen. Confirm the patient's name and date of birth appear around the content and that no provider notes appear.
3. Press **Next** and **Previous**. Confirm each change appears within a second.
4. Open another patient in the provider window. Confirm the display goes neutral immediately and the dialog offers to end the session or return.
5. Return to the first patient and show a screen. Reload the provider tab. Confirm the same session resumes and the display pairs again without a new window, and that no pop-up blocker prompt appears. Repeat with pop-ups blocked for the staff app; the display must still pair.
6. Close the display window by hand. Confirm the presenter view reports the display closed and the session ends after 10 seconds unless the window is reopened.
7. Start again. Sign out in the provider window. Confirm the display clears before the sign-in page appears.
8. Start again. Switch organization or practice. Confirm the display clears.
9. Open the browser's developer tools on the display window. Confirm it shows no cookies, no local storage, and no session storage for the Care origin, and no requests to the API.
10. Open the display address directly in a new tab with no provider. Confirm it shows a waiting screen and nothing about any patient.
11. Show a screen, then leave the presenter view for another page and work there for a few minutes. Confirm the session is not ended and that the 58-minute warning, if you wait for it, appears on the page you are on.
12. Start a session and close the display window before it connects. Confirm the session ends after 2 minutes. Start two sessions in turn and confirm the test screens show different `Test Session` codes.
13. On the patient page, confirm **Display sessions** lists the sessions above with the right end reasons.

## Known limits and what to try

- **The display window will not pair.** A display window left open from an earlier session by a different provider tab cannot be paired from this tab. Close the old display window and start again.
- **Pop-up blocked.** Allow pop-ups for the staff app. A reload does not need a pop-up.
- **"A display session is open in another window."** Another tab on this computer holds the session. Use **End it**, or close the other tab.
- **A session with end reason unknown and no screens in the history.** A start whose audit row could not be written is closed at once. The history keeps it, because records are not deleted.
- **"You already have an open display session."** A session was left open, for example after a crash. Use **End the open session**. The server also closes it after 5 minutes without a heartbeat.
- **No Start display button.** The build has no screens turned on, or the user lacks the clinical grant or PHI access.
- **Test screens in production.** They are hidden by design.

## Arrow Care visit workspace

The visit workspace (`/clinical-review/<patient>/visits/<visit>`) embeds the patient display controls beside a visit's counseling step rail, prior evaluation summary, and medical referral hold banners. It is a customer clinical surface only and does not appear on operator views under `/admin/orgs/...`.

- **Rollout switch.** Controlled platform-wide by `platform.care_visit_workspace` in **Platform settings**. The switch is stored only in the database (there is no environment-variable override) and defaults to off. **Reset to defaults** leaves `platform.care_visit_workspace` unchanged; change it only through its own toggle. When off, the patient page hides **Open Care Visit**, the workspace route shows an unavailable notice, workspace API calls return `404`, and non-test Care presenter screens are hidden in the staff app and refused by the server (`403` with `presenter_screen_gate_disabled`, leaving any active test-screen display session open).
- **Appointment types.** Hearing evaluation visits show the full seven-step rail; fitting visits show the four-step fitting rail when an earlier Arrow Care evaluation is on file (and fall back to all seven steps with a notice when none exists); unmapped appointment types show a manager-mapping banner with all seven steps; unsupported types (`other`) omit the rail while keeping display controls available.
- **Medical referral hold and unknown status.** An active medical referral hold from the current or an earlier visit appears in the header right after the visit type. If an earlier visit's referral notes cannot be parsed, the workspace displays an amber **Earlier referral status unknown** warning badge beside the hold slot with guidance to check earlier visits before starting; it never blocks any step and never exposes raw prior-visit details.
- **Display controls inside the workspace.** Starting the display from the workspace keeps the provider on the workspace URL. When a display session is already open for another visit of the same patient, the workspace offers a link to that visit and a **Switch display to this visit** action that enforces the same-day rule.
- **Results & Outcome step and Your Results wall screen (`p02-unaided-results`).** The **Results & Outcome** step displays provider-only unaided clinical details (measured date, per-ear 4-frequency PTA and severity label, binaural ASI, strict ANSI SII, speech-importance coverage, withheld-SPL warnings, asymmetry notice, and intake tie-back) alongside the **Your Results** patient wall screen (`Your Speech Access Score`, per-ear plain-language severity labels, and an optional month-year banner when the provider opts in to present an earlier audiogram for that session). Use **Refresh results** to pull newly ingested NOAH audiograms immediately while presenting; the display also polls at a bounded interval until today's audiogram arrives. Providers record the counseling outcome, closed reason, optional note (required for **Other** / **Other medical concern**), and carried-forward medical clearance checkbox (shown only for an earlier-visit hold). Changing a saved **Medical referral** on the current visit requires choosing **Referral entered in error** (withheld once a later visit — including a later same-day visit that is `arrived`, `ready`, or `completed` — has taken place) or **Medical clearance received**; recorded markers remain visible on provider views across later edits unless the outcome returns to **Medical referral**.
