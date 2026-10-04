# NOAH ES connection — operations

A platform operator connects one practice to NOAH ES from the practice org page, next to EHR connection. The operator confirms the tenant ID with the practice, enters it, and then either approves the request in the Noah portal or forwards the portal link to the practice's Noah admin. Quiver does not email a link. The page is not a Feature Access switch, and it does not appear for a network.

This page is the operator runbook. Care signup is a later increment. Harvest and event delivery are on this page once the practice is connected.

## Who starts the connection

A platform operator opens the practice org page and chooses **NOAH ES**. The practice must be an audiology practice or an ENT practice. The operator confirms the tenant ID with the practice before typing it. Do not submit an ID from memory or from an old note. The ID is on the Noah ES portal under My Account. HIMSA documents the steps in [How to find my Tenant ID](https://himsanoah.atlassian.net/wiki/spaces/AD/pages/3814457376/How+to+find+my+Tenant+ID). Quiver does not ask for a region, and it does not email a link. Quiver also cannot check that the tenant belongs to this practice, because Noah ES does not return a tenant or company name.

## What the operator does next

Quiver asks NOAH ES for every patient field except Unknown, every action data type in the catalog, Advanced user-account access, and non-exclusive patient management. The call uses the platform app credentials for the selected target. QA uses `https://api.qa.eu.noah-es.com`. US production uses `https://api.us.noah-es.com`. An empty target does not call HIMSA. When HIMSA accepts, the page shows the tenant ID and a link to the Noah portal page HIMSA returned, and only when that host is on the allowlist for the selected target. The link opens in a new tab. Either the operator signs in to Noah with a login the practice provided and approves, or the operator sends that same link to the practice's Noah admin to approve. Refresh grant stays on the Quiver page. Quiver does not collect the Noah password. QA holds no real patient data. After approval, Refresh grant reads what was actually granted. Approval itself has no callback into Quiver. Once the practice is connected, that same refresh registers Quiver to receive change notices. A later notice is not how approval is detected.

If the call does not finish, the page keeps the tenant ID and asks the operator to submit that same ID again. If HIMSA returns a portal address that is not on the allowlist, or does not recognize the tenant ID, the practice stays not started and the operator can enter a different ID.

## Status meanings

| Status              | What the operator sees                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Not started         | HIMSA has not accepted a tenant ID. The form is on the page.                                                                                                                                                                                                                                                                                                                                                  |
| Pending approval    | HIMSA accepted the app connection. Approve it in the Noah portal, or every requested item is still pending. The page shows the bound tenant ID.                                                                                                                                                                                                                                                               |
| Connected — full    | Every requested field and data type was granted.                                                                                                                                                                                                                                                                                                                                                              |
| Connected — partial | At least one item was granted and at least one was denied, is still pending, or was not returned by HIMSA. This is success with a warning. The page shows one row per field on four tabs — patient fields, data types, user account, and patient management — with columns for requested and approved. Each tab shows how many rows are approved. A denied, pending, or omitted field is not marked approved. |
| Denied              | Nothing was granted, and at least one item was denied.                                                                                                                                                                                                                                                                                                                                                        |
| Revoked             | A later refresh found that a previous grant is gone.                                                                                                                                                                                                                                                                                                                                                          |

This step does not issue a link and does not expire a request. After HIMSA accepts a tenant ID, that ID stays on the page and the form does not come back.

Refresh grant asks NOAH ES again. A transport error does not change the saved status. A not-found response while the request is still pending leaves it pending. A not-found response after something had been granted moves the status to revoked, unless Update request is still waiting for approval. In that window the saved grant stays.

**Update request** re-posts the current catalog for a tenant that is already bound. The page keeps the current status and grant, shows the new Noah portal link, and says the wider request is waiting for approval. Approve it in the Noah portal, then use Refresh grant. A refresh before that approval leaves the waiting line in place. Until that approval, newly requested names show as not returned. That is expected.

When the practice is connected, that same refresh also reads one page of patients and, when the page has a patient, opens that chart. The page shows whether the list and the chart succeeded. It does not show a patient name, birth date, or id. An empty list is a successful list check and says that no chart was opened, which is expected in QA. A failed patient read does not change the grant status. Leaving connected (pending, denied, or revoked) clears the stored read check.

Submitting the same tenant ID again does not create a second app connection. It opens the same portal link. Use Update request, not Start connection, to ask for the wider catalog. A different tenant ID is refused once HIMSA has accepted one, and the page keeps showing the bound tenant ID. If HIMSA does not recognize the tenant ID, the practice stays not pending and the operator can enter a corrected ID.

If HIMSA rejects the platform app credentials, the practice stays unconnected and the page says the app credentials were rejected. That is not a denied practice. QA uses a QA HIMSA account only.

## Harvest

When the practice is connected, full or partial, the page has **Harvest**. It starts one backfill for this practice. The page shows running, succeeded, partial, failed, or interrupted, and counts only. It does not show a patient name or id. A failed run also shows why it stopped: the practice was not connected when the grant was read, HIMSA rejected the app credentials, the patient list could not be read, or consecutive patient failures hit the cap. That grant read happens after the harvest is accepted, so a practice that loses its connection shows up as a failed run.

Harvest and a Suno sync for the same practice do not run at the same time. A long backfill makes the scheduled Suno harvest skip that practice with already-running until the backfill finishes. That is intended. There is no separate button to mark a run failed. A deploy or a stale run is closed by the existing ingest shutdown and sweeper.

If a session or action has no id, the page says later action reads were skipped. The run can still succeed. A denied data type is skipped and counted. The raw chart and each action are kept. Recognized audiogram, real-ear, tympanometry, and speech actions become measures. Other action types stay as captures. SSN stays in the stored chart with the rest of the chart. It is not copied onto the patient row.

If the page says "The HIMSA client secret for this NOAH ES target is missing or is for a different target," Quiver did not contact HIMSA. The practice stays not started, and the tenant ID is not held. A platform admin creates or corrects the HIMSA client secret for this environment (see [Secrets and encryption](secrets-and-encryption.md)). The operator then submits the tenant ID again.

## Change notices

Once the practice is connected, Refresh grant also registers Quiver to receive change notices from NOAH. A failed registration does not undo the grant. The page shows whether that registration is active, not registered, failed, or missing. Missing means Quiver is connected and HIMSA no longer has the registration, or the registration points somewhere else. Not registered means Quiver never completed it. Refresh grant registers it. That state is also expected on a laptop whose API address is not public HTTPS. On the US target, Quiver does not register yet. HIMSA has not confirmed the US host or redelivery, so not registered is expected there. A practice that was connected before change notices shipped stays not registered until the next Refresh grant or the catch-up tick registers it.

The page also shows when a notice was last received, how many notices are waiting, and how old the oldest one is. Zero waiting is not a sign that notices are healthy. A connected practice that is not registered, or whose registration is missing, is an alarm when this environment registers webhooks. On the US target that state is expected and is not an alarm. A backlog that is too old is still an alarm. A registered practice that is simply quiet is not.

A change usually appears in seconds. It can wait out a deploy, a full harvest, or the 30-minute catch-up. It is not real time. A burst of notices becomes one harvest for that practice. The page does not list the notices and does not show a patient name or id.

Leaving connected (pending, denied, or revoked) asks NOAH to drop the registration and stops new ingest. It does not delete stored charts, measures, or the notice rows. Removing that data is a separate request.
