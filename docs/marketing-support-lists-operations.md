# Marketing support lists — operations

## Turning the flag on

`marketing.support_lists` is off for every role, including new Platform orgs. There is no `platform_admin` auto-grant. Enable a pilot on Feature Access for the practice that owns the patients.

## Building a list

1. Open **Marketing → Support lists** (Practice shell).
2. Create a list. Status **Draft** can preview; only **Active** can run.
3. A new list starts with no rules and stream dedupe on. Load List A (45-day post-fit, Fitting or Test and Fit, device not returned, no visit in the next 3 months) or List B (completed visit, 5 days, age 18 or older), or add rules. Every rule is combined with AND. Rules that cannot name a visit or a device match nobody. On an event delay, **At least** is how many days must have passed and **At most** is optional. Leave **At most** empty to keep every event that has already waited long enough, including fittings from years ago. Set both, for example 45 and 120 on fitting completed, to keep fittings inside that window and leave older ones off the list. **At most** has to be a whole number at least as large as **At least**. An older fitting outside the window does not drop a patient who also has a newer fitting inside it. Exclude email domains drops addresses at the hosts you add. `example.com` is that host only. `*.example.com` also drops `mail.example.com` and deeper hosts, and leaves `ada@example.com` on the list. Check **Exclude patients with no email** to drop a blank address; that checkbox can stand alone. A patient whose address is present stays unless a host pattern matches it.
4. Preview refreshes as the draft changes. Confirm run stays off until that preview returns, and a newer draft cancels the preview already in flight. The server stops that patient walk when the connection closes and does not return the partial count. The count and sample do not write membership rows. If the practice is over the patient ceiling, preview and run fail instead of returning a short count.
5. Order CSV columns. That order is also the webhook token order. Download uses the server file, not the preview table.
6. Run now on an Active list saves the draft you are looking at, then writes hits. Run now from the list index uses the saved document. Mark rows activated when the handoff happened outside Quiver. On the list index, Run now, Pause, and Duplicate show a busy state only on the row you clicked. The other rows stay usable.

Stream dedupe skips a patient who already has a live membership on **this** list. List A’s preset leaves stream dedupe off. List B’s preset turns it on. List A does not suppress List B.

## Handing a list to a partner

On **Delivery → Webhook**, set the partner URL, POST or GET, header names and values, and a template. Header values are stored encrypted and are not shown again. Leave a saved header's value blank to keep it. Remove a saved header before you save when it should be deleted. Payload preview uses the columns on the list and the first matching patient. Send walks unactivated hits, or the rows you selected, in short batches. Stop leaves the rest unactivated. A paused list cannot send. Run now, send, and inviting a recipient refresh the list counts on screen.

Invite the people who should download the CSV. Enter their emails on **Delivery → CSV invite**. Quiver emails each person a page link. Recipients see the list name in the email, on the download page, and in the file name. Anyone who scripted `<slug>.download.csv` or `<slug>.membership.csv` has to expect `<list-name>_<YYYY-MM-DD>.csv`. There is no copy-link control. At most one active invite exists for a list and email. If one address in a batch cannot be mailed after another message has already gone out, the sent invites stay active and the form keeps the addresses that were not mailed. Those failed grants are revoked so they can be sent again. If every address fails, nothing stays active. Revoke an invite that should stop working. An invite lasts 14 days, and the recipient can download again until it expires or is revoked. The runs list shows the invite as `issued` and each successful download as `completed`. Two invite links in the same browser download the list named in that link, and each link is verified on its own.

On the Apex download page the recipient chooses which runs to include. Full list is the default and is one click away. "Since my last download" is tracked per email. It checks runs that email has not downloaded yet, never checks Earlier items, and starts when this ships. Staff membership CSV does not gain a run picker. A runs download records the runs that were selected, including a selection that exports no rows, and records Earlier items when the recipient included them. Ninety days (90 × 24 hours) after the invite expires or is revoked, whichever comes first, the daily purge removes that invite's download history and code attempts. The invite grant remains. After the purge the shortcut says there is no previous download.

## What operators should not expect yet

- Timed auto-watch. The Apex guest shell is only the CSV retrieve page for an invited email. It does not open a visit packet.
- HAF as a first-class appointment type, a Pediatric quiver key, or private-pay / warranty filters (dropped).
- A device “not returned” check that is tied to the same visit as the trigger. The check is the live hearing-aid device until that visit link exists in CDR.

## PHI

Preview samples, membership rows, and CSV files are PHI. Org switch and logout clear the React Query cache. Do not paste CSV cells into tickets or audit notes.
