# NOAH ES connection — operations

A platform operator can ask one practice's NOAH account admin to approve an app connection. Quiver does not email the link. The feature `integrations.noah_es` stays off until someone turns on the Platform organization grant for the `platform_admin` role in Feature Access. That switch is not a migration, and shipping this flow does not turn the feature on in production.

This page is the operator runbook. Clinical reads, webhooks, and Care signup are not part of this step.

## Who mints the link

A platform operator opens the practice org page and chooses **NOAH ES**. The practice must be an audiology practice or an ENT practice. The operator mints an approval link and copies it. The link is shown once. Reloading the page clears it. Quiver does not send the link. The operator gives it to the practice's NOAH location or account admin through whatever channel that practice already uses.

The person who opens the link does not sign in to Quiver. The page shows the practice name and a Continue button. It does not show patients, grant details, or a tenant id.

## What the NOAH admin does

Continue sends the browser to the HIMSA sign-in configured for QA. After a successful sign-in, Quiver asks NOAH ES for an app connection that does not request control of patient management, then sends the browser to the NOAH portal page HIMSA returned, when that host is on the allowlist. If the host is not allowlisted, Quiver does not redirect there.

Until the QA hosts are confirmed, the allowlists are empty and those redirects fail closed. Do not type production HIMSA hosts into the environment to try this.

## Status meanings

| Status              | What the operator sees                                                                                                                                      |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Not started         | No link has been minted.                                                                                                                                    |
| Link issued         | A live link exists. The token itself is not shown again.                                                                                                    |
| Pending approval    | The portal was reached. The grant is not back yet, or every item is still pending.                                                                          |
| Connected — full    | Every requested field and data type was granted.                                                                                                            |
| Connected — partial | At least one item was granted and at least one was denied or is still pending. This is success with a warning. The page lists the denied and pending names. |
| Denied              | Nothing was granted, and at least one item was denied.                                                                                                      |
| Expired             | The link died unused. Mint another one.                                                                                                                     |
| Revoked             | A later refresh found that a previous grant is gone.                                                                                                        |

Refresh grant asks NOAH ES again. A transport error does not change the saved status. A not-found response while the request is still pending leaves it pending. A not-found response after something had been granted moves the status to revoked.

Minting again is allowed from not started, link issued, pending, and expired. The previous unused link stops working. Minting is refused when the status is connected, denied, or revoked.

If HIMSA rejects the platform app credentials, the status stays link issued and the page says the app credentials were rejected. That is not a denied practice. The approval link can be opened again after the registration question is resolved. The public page does not explain the rejection.

## Flag off

With no Platform grant, the org page does not show NOAH ES, the operator API responds as not found, and a public link fails the same way as a bad link. Do not turn the grant on in production as part of this release. QA uses a QA HIMSA account only.
