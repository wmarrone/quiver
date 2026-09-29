# NOAH ES connection — operations

A platform operator connects one practice to NOAH ES from the practice org page, next to EHR connection. The operator enters the tenant ID and then approves the request in the Noah portal with that practice's Noah admin login. Quiver does not email a link. The page is not a Feature Access switch, and it does not appear for a network.

This page is the operator runbook. Clinical reads, webhooks, and Care signup are not part of this step.

## Who starts the connection

A platform operator opens the practice org page and chooses **NOAH ES**. The practice must be an audiology practice or an ENT practice. The operator already has that practice's Noah tenant ID and a Noah ES admin login for that tenant. They enter the tenant ID on this page. The ID is on the Noah ES portal under My Account. Quiver does not ask for a region, and it does not email a link. An unauthenticated approval link is a later step.

## What the operator does next

Quiver asks NOAH ES for an app connection that does not request control of patient management. The call uses the platform app credentials for the selected target. QA uses `https://api.qa.eu.noah-es.com`. US production uses `https://api.us.noah-es.com`. An empty target does not call HIMSA. When HIMSA accepts, the page shows the tenant ID and a link to the Noah portal page HIMSA returned, and only when that host is on the allowlist for the selected target. The link opens in a new tab. The operator signs in to Noah with the practice admin login and approves. Refresh grant stays on the Quiver page. Quiver does not collect the Noah password. QA holds no real patient data. After approval, Refresh grant reads what was actually granted. There is no callback into Quiver.

If the call does not finish, the page keeps the tenant ID and asks the operator to submit that same ID again. If HIMSA returns a portal address that is not on the allowlist, or does not recognize the tenant ID, the practice stays not started and the operator can enter a different ID.

## Status meanings

| Status              | What the operator sees                                                                                                                                      |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Not started         | HIMSA has not accepted a tenant ID. The form is on the page.                                                                                                |
| Pending approval    | HIMSA accepted the app connection. Approve it in the Noah portal, or every requested item is still pending. The page shows the bound tenant ID.             |
| Connected — full    | Every requested field and data type was granted.                                                                                                            |
| Connected — partial | At least one item was granted and at least one was denied or is still pending. This is success with a warning. The page lists the denied and pending names. |
| Denied              | Nothing was granted, and at least one item was denied.                                                                                                      |
| Revoked             | A later refresh found that a previous grant is gone.                                                                                                        |

This step does not issue a link and does not expire a request. After HIMSA accepts a tenant ID, that ID stays on the page and the form does not come back.

Refresh grant asks NOAH ES again. A transport error does not change the saved status. A not-found response while the request is still pending leaves it pending. A not-found response after something had been granted moves the status to revoked.

Submitting the same tenant ID again does not create a second app connection. It opens the same portal link. A different tenant ID is refused once HIMSA has accepted one, and the page keeps showing the bound tenant ID. If HIMSA does not recognize the tenant ID, the practice stays not pending and the operator can enter a corrected ID.

If HIMSA rejects the platform app credentials, the practice stays unconnected and the page says the app credentials were rejected. That is not a denied practice. QA uses a QA HIMSA account only.
