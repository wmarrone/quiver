# Marketing support lists — operations

## Turning the flag on

`marketing.support_lists` is off for every role, including new Platform orgs. There is no `platform_admin` auto-grant. Enable a pilot on Feature Access for the practice that owns the patients.

## Building a list

1. Open **Marketing → Support lists** (Practice shell).
2. Create a list. Status **Draft** can preview; only **Active** can run.
3. Load List A (45-day post-fit) or List B (completed appointment review), or edit the closed criteria document.
4. Refresh preview. The count and sample do not write membership rows. A **partial** count means the scan cap was hit — treat it as incomplete, not a silent undercount.
5. Pick CSV columns (allowlist only). Download uses the server file, not the preview table.
6. Run now to upsert hits. Mark a row activated when the handoff happened outside Quiver.

Stream dedupe skips a patient who already has a live membership on **this** list. List A does not suppress List B.

## What operators should not expect yet

- Partner webhook send, destination allowlist, or template hydrate (slice 4 — still gated).
- OTP web CSV, timed auto-watch, or Care/Apex surfaces.
- HAF as a first-class appointment type, a Pediatric quiver key, or private-pay / warranty filters (dropped).

## PHI

Preview samples, membership rows, and CSV files are PHI. Org switch and logout clear the React Query cache. Do not paste CSV cells into tickets or audit notes.
