# Quiver sidecar (FEAT-54 Increment-001 spike)

Local observer for the locked Suno **app** origin (`https://app.suno.tech`). It classifies session and page in an **in-tab** pane, and the **Arrow** tab looks up the clinic on the local Arrow API (`http://localhost:3000`) with the signed-in session. It is a spike. **Not for sharing PHI.**

This is not a Quiver client. Do not expect OAuth, a product overlay, or a store listing.

## Chrome — load unpacked (primary)

1. From the repo root: `pnpm --filter @quiver/sidecar build` (emits a single classic IIFE at `dist/content.js` with no `import`/`export`; the manifest loads that file).
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. **Load unpacked** and select this folder: `apps/sidecar`.
5. Open `https://app.suno.tech/login`.
6. Expect a pane docked on the right, with a Nightfall tab bar. The **Data** tab shows the classification JSON (`"session": "signed_out"`, `"route": "/login"`). The **Arrow** tab uses the signed-in session on `http://localhost:3000`. Icon buttons on the right of that bar dock the pane to the side, dock it to the bottom, or minimize it. Drag the pane's inner edge to resize it. Minimize hides the pane and leaves a 44px Arrow mark at the bottom right; click the mark to open the pane again. Suno's `.app-layout` width becomes `100vw` minus the pane when the dock is on the side. On the bottom, `.app-layout` and `[data-testid="layout-side-menu"]` each take `100vh` minus the pane, so the login UI stays beside or above the pane. Sign-in opens `http://localhost:5173/auth/initiate`.

After a real clinician sign-in, reload the unpacked extension. The rail prints the classification JSON. Two sections are fixed. Every other path follows one id rule.

- `/login` and `/login/…` → route `/login`. Session is `signed_out` on that page, or when a password field is present.
- `/scheduling` and `/scheduling/…` → route `/scheduling`. Session is `signed_in` when the shell has an `<a href>` to `/scheduling` or `/patients`. Digits under scheduling are not params.
- Any other path keeps its words. A digit after a word is that word's id: kebab-case becomes camelCase, one trailing plural `s` is dropped, then `Id` is appended (`patients/1` → `patientId`, `visit-tracker/2` → `visitTrackerId`, `chart-notes/3` → `chartNoteId`). A word ending in `ss` is left as-is (`address/4` → `addressId`). A digit that does not follow a word stays `:id` and is left out of params. A query string and a trailing slash are ignored.

`extras` is separate from that rule. A reader is attached to one or more exact route templates and fills a shared bag. Markup added or removed re-reads extras even when the URL stays the same. Readers today:

- `/patients/:patientId/noah` → `noah_id` from `input#noah-id`, `noah_es_id` from `input#noah-es-id`
- `/inventory/:inventoryId/edit` → `order_number` from `input#clinic-order-number`

Practice/staff join fields may appear when Ask A / Ask B allowlists fill (see below).

**Live verification is navigate + read the panel only (Mark lock).** Do not create or edit appointments, patients, visits, or notes. This extension is a read-only observer: it must not click EHR buttons, fill scheduling or patient fields, autosubmit, or send any write (no POST/PUT/PATCH/DELETE, no Quiver writes, no network).

## Edge notes

Same MV3 package. `edge://extensions` → Developer mode → Load unpacked → `apps/sidecar`. The spike UI is the in-tab dock, so a browser side-pane API is not required. If a managed build strips content scripts on the app origin, record that after a real check.

## Managed browsers

Unpacked installs are often blocked by enterprise policy. IT can allowlist this extension id once a corporate package exists. No public store listing in this increment.

## Live fingerprint (Mark) — field names only

After login, **Suno’s React app** (not this extension) loads a staff profile from the Partner API auth `users/me` resource on the **API hostname** (different from `app.suno.tech`). Field names only — **never commit a real payload**, JWT, clinic address/phone, EIN, or NPI:

- `first_name`, `last_name`, `id`, `email`, `role`
- `groups[].name`
- `practice.id`, `practice.name`
- `default_clinic.id`, `default_clinic.name`, `default_clinic.display_name`

This extension **must not** perform any network I/O to that API host or to any origin (H1). Never call that host.

**Blackhat 2026-09-16 — Ask A + Ask B approved with locks. Ask C (network users-me) DENIED.**

| Ask   | What                                                                                                                                                       | Increment-001                                                                                                                                                                                                                                                     |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A** | Isolated `getItem('selectedClinic')` only (named helper, no key iteration)                                                                                 | **Approved.** Allow practice id, optional clinic id, clinic/practice name/label. Drop tokens, EIN, NPI, address, phone, email, billing keys. No raw JSON dump.                                                                                                    |
| **B** | Static MAIN content script reads an **already loaded** in-memory staff profile. `postMessage` to isolated; `event.origin` must be `https://app.suno.tech`. | **Approved, stubbed.** No `scripting` permission. Cache locator is **unknown** — MAIN posts an empty envelope. Do not walk `window` keys. Allow staff id, email, optional display name, practice id/name. Drop tokens, role/groups dumps, default-clinic secrets. |
| **C** | Extension network call for users-me                                                                                                                        | **Denied.** H1. Never call the Partner API host.                                                                                                                                                                                                                  |

Practice-only from A is shown as `practice_only` (staff still `not_observed`). Identity is `observed` when allowlisted staff **and** practice fields exist. Synthetic fixtures only.

## Later path (not this increment)

A Chrome / Edge **browser side pane** could render the same classification model. That needs a new permission and a Mark re-lock. Do not ship it in the spike.

## Permission justification

| Manifest entry                                 | Why Increment-001 needs it                                                                                                                                            | Why not broader                                                                                                                                                                                                                            |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `host_permissions`: `https://app.suno.tech/*`  | Origin lock next to the static content-script match                                                                                                                   | Not a wildcard of every site. Not a `*.suno.tech` glob. Not the Partner API hostname.                                                                                                                                                      |
| `host_permissions`: `http://localhost:3000/*`  | The service worker calls the local Arrow API with the existing `quiver.sid` session.                                                                                  | Not a production host. Not the Suno Partner API. The content script does not call it.                                                                                                                                                      |
| `content_scripts.matches`: same origin         | Observe URL + visible chrome; mount the in-tab rail                                                                                                                   | Static match only. No scripting permission.                                                                                                                                                                                                |
| `content_scripts.all_frames`: `false`          | **H2.** Inject only the top app-origin frame. Nested frames (SSO, payments, Noah, blank children) are not the EHR chrome we classify and must not get a second panel. | Never `true`. A child frame could host password/MFA.                                                                                                                                                                                       |
| Blank-frame match key                          | **Omitted (H2).** Blank frames are not Suno. Injecting there is a confused-deputy path.                                                                               | Do not add that key.                                                                                                                                                                                                                       |
| Permissions array                              | Empty.                                                                                                                                                                | No cookies API, no `chrome.storage`, no tabs, no scripting (MAIN is a static `content_scripts` entry, not `chrome.scripting`), no request intercept, no identity, no debugger, no clipboard, no native messaging, no side-pane permission. |
| `content_scripts` MAIN entry                   | Ask B: isolated cannot see page memory. Static `world: MAIN`, `all_frames: false`.                                                                                    | No extra permission. MAIN must not mount the panel or walk `window` keys.                                                                                                                                                                  |
| No network APIs in the content or MAIN scripts | The page observer stays read-only.                                                                                                                                    | The service worker is the only Arrow client, and only for `http://localhost:3000`.                                                                                                                                                         |

## What this increment does not do

- **Observe-only (Mark).** No writes of any kind. No forms that mutate Suno. No clicks, field fills, or autosubmit in the EHR. Live check = navigate existing tabs and read the spike panel.
- No network I/O from the content script or the MAIN script, including to the app origin. The service worker may call the local Arrow API only. No POST/PUT/PATCH/DELETE. Ask C denied.
- No Quiver writes.
- No cookie-jar or `chrome.storage`. Dock edge, size, and whether it is minimized are stored under the named page key `quiver-sidecar-dock`. Isolated may `getItem('selectedClinic')` only for clinic identity. No key iteration.
- No patient EHR identifiers in the panel. Allowlisted practice/staff join fields may show.
- MAIN script is a stub until a live pass names the in-memory staff-profile path. Do not scrape random `window` keys.
- Not on `deploy-test` and not in root `pnpm dev`.
