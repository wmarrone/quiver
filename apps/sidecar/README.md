# Arrow Care Bolt (`apps/sidecar`)

Observe-only Chrome / Edge MV3 sidecar for Suno. Bolt displays the signed-in Quiver viewer, clinic connection status, and transient patient confirmation (name + US short date of birth) beside Suno without modifying EHR workflows or storing PHI.

For the full security model, AWS Secrets Manager signing-key ownership, IT managed-browser rollout (`ExtensionInstallForcelist`), rollback runbook, and clinic troubleshooting matrix, see [`docs/sidecar-security-and-operations.md`](../../docs/sidecar-security-and-operations.md).

## Build targets & channel isolation

Every build requires an explicit channel target (`SIDECAR_TARGET=dev|test|prod`). In CI (`CI=true` or `GITHUB_ACTIONS=true`), an unset `SIDECAR_TARGET` fails closed; locally it defaults to `dev`.

| Target | Extension name         | Suno host / path scope                                    | Quiver API / Sign-in                                                | `host_permissions`                                     | `update_url`                               |
| ------ | ---------------------- | --------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------ |
| `dev`  | Arrow Care Bolt (Dev)  | `http://localhost:5173/bolt/fixture/*` (never live Suno)  | `http://localhost:3000` / `http://localhost:5173/auth/initiate`     | `http://localhost:3000/*`                              | Omitted (unpacked)                         |
| `test` | Arrow Care Bolt (Test) | `https://app.arwaud.com/bolt/fixture/*` (never live Suno) | `https://api.arwaud.com` / `https://app.arwaud.com/auth/initiate`   | `https://api.arwaud.com/*`                             | `https://app.arwaud.com/bolt/updates.xml`  |
| `prod` | Arrow Care Bolt        | `https://app.suno.tech/*`                                 | `https://api.arrowaud.io` / `https://app.arrowaud.io/auth/initiate` | `https://app.suno.tech/*`, `https://api.arrowaud.io/*` | `https://app.arrowaud.io/bolt/updates.xml` |

- **`test` and `dev` never contain or run on live Suno** (`https://app.suno.tech`), and **`prod` never contains test, dev, fixture, or `http://` origins**. `scripts/verify-bundle.mjs` fails closed on any cross-channel origin leak.
- On the `test` (and `dev`) fixture fallback, `host_permissions` contains only the Quiver API origin — the fixture host is omitted from `host_permissions` because Chrome ignores paths in `host_permissions` and the worker never fetches the fixture host. Path scoping to `/bolt/fixture/` is enforced by `content_scripts[].matches`, `src/classify.ts`, and `src/workerHandler.ts` (`isTrustedRefreshSender`).
- **Clinic workstations install the `prod` extension only** (never `test`).

## Local development (Chrome / Edge — Load unpacked)

1. From the repo root, build the self-contained `dev` bundle into `apps/sidecar/dist/`:
   - `pnpm --filter @quiver/sidecar build:dev`
   - (Emits generated `dist/manifest.json` and classic IIFE scripts `dist/content.js`, `dist/main.js`, `dist/worker.js` with no top-level `import`/`export`.)
2. Open `chrome://extensions` (or `edge://extensions`) and enable **Developer mode**.
3. Click **Load unpacked** and select **`apps/sidecar/dist`**.
4. Open a local fixture page under `http://localhost:5173/bolt/fixture/...` (never live Suno with `dev`).

### Useful commands

```bash
pnpm --filter @quiver/sidecar build:dev
SIDECAR_TARGET=dev pnpm --filter @quiver/sidecar verify:bundle
SIDECAR_TARGET=test SIDECAR_COMMIT_COUNT=1800 pnpm --filter @quiver/sidecar build
SIDECAR_TARGET=test pnpm --filter @quiver/sidecar verify:bundle
SIDECAR_TARGET=prod SIDECAR_VERSION=v2026.11.30.1 pnpm --filter @quiver/sidecar build
SIDECAR_TARGET=prod pnpm --filter @quiver/sidecar verify:bundle
pnpm --filter @quiver/sidecar test
pnpm --filter @quiver/sidecar typecheck
pnpm --filter @quiver/sidecar lint
```

## Route & session classification

- `/login` and `/login/…` → route `/login`. Session is `signed_out` on `/login` or when an `<input type="password">` field is visible.
- `/scheduling` and `/scheduling/…` → route `/scheduling`. Session is `signed_in` when shell navigation links to `/scheduling` or `/patients`.
- Any other path keeps its words; a numeric segment after a word becomes `:wordId` (kebab-case → camelCase, trailing plural `s` dropped except `ss`, e.g. `/patients/123` → `/patients/:patientId`). Query strings and trailing slashes are ignored.
- When `SUNO_PATH_PREFIX` is set (such as `/bolt/fixture/` on `test`/`dev`), URLs outside that prefix are rejected and the prefix is stripped before route classification.

## Staff identity & Ask A / B / C status

- **Ask A (approved):** Isolated content script reads only `localStorage.getItem('selectedClinic')` via `src/selectedClinic.ts` (no key iteration; drops tokens, billing, contact, and identifier fields).
- **Ask B (approved, currently stubbed):** Static MAIN script (`src/main.ts`) posts a null payload envelope to the isolated content script on the channel's `SUNO_APP_ORIGIN`. **The Suno user isn't checked yet** in live Suno — the mismatch guard is implemented and unit-tested, and until an approved reader lands in a separate Blackhat-reviewed change, the panel displays `"Not you? Sign out of Quiver."` directly under the Quiver viewer name.
- **Ask C (denied):** Bolt never fetches Suno's Partner API or any non-Quiver host.

## Permission justification & invariants

| Manifest / runtime control             | Purpose                                                                                                                                                        | Boundary                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `permissions: []`                      | None required.                                                                                                                                                 | No `cookies`, `storage`, `tabs`, `scripting`, `webRequest`, `clipboard`, or `sidePanel`.                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `host_permissions`                     | Service worker GETs to the channel's Quiver API (`prod` also lists `https://app.suno.tech/*`; `test`/`dev` fixture fallback lists only the Quiver API origin). | Never `*.suno.tech`, never `<all_urls>`, never the Suno Partner API, never cross-channel hosts.                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `content_scripts[].matches`            | Observe URL and chrome; mount the docked shadow-DOM shell (`content.js` in `ISOLATED`, `main.js` in `MAIN`).                                                   | Strict per-channel origin (and `/bolt/fixture/*` on `test`/`dev`). `all_frames: false`, `run_at: document_idle`, no `match_about_blank`.                                                                                                                                                                                                                                                                                                                                                                                |
| No `externally_connectable` / no `key` | Pages cannot message the worker; CRX3 header carries the public key.                                                                                           | Worker validates `chrome.runtime.id`, `frameId === 0`, numeric `tab.id`, and channel origin + path prefix before handling any message.                                                                                                                                                                                                                                                                                                                                                                                  |
| Observe-only & zero PHI persistence    | Safe clinic companion beside Suno.                                                                                                                             | Never clicks, focuses, fills, submits, dispatches events, reads `.value`, or monkey-patches `window.history`. Allowed host-page writes are `#quiver-sidecar-host`, `#quiver-sidecar-reserve` (`html[data-quiver-sidecar-dock]`, `--quiver-sidecar-dock`), and `localStorage['quiver-sidecar-dock']` (`{ edge, size, minimized }` only). Patient name, DOB, and launch links live in memory/DOM only and clear immediately on navigation, sign-out, viewer change, mismatch, impersonation, 15 s timeout, or `pagehide`. |
| Worker network allowlist               | Read-only clinic, patient, and visit launch lookup with existing `quiver.sid` cookie.                                                                          | GET-only to four fixed routes: `/auth/session`, `/api/suno/sidecar/clinic`, `/api/cdr/patients?ehrId=...&client=sidecar`, and `/api/cdr/patients/:patientSlug/launch-lookup?client=sidecar[&appointmentId=...]`. Content and MAIN scripts have zero network constructors. Launch links open on `ARROW_WEB_ORIGIN` (derived from `ARROW_SIGN_IN_URL`) via plain `<a target="_blank" rel="noopener noreferrer">` anchors with opaque slugs only.                                                                          |
