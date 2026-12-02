# Assistant MCP — operations

The assistant connection is off until an operator turns on the platform setting `platform.assistant_mcp`. The catalog default is off. An environment value overrides the database only when `PLATFORM_ASSISTANT_MCP` is exactly `true` or exactly `false`. Deployed tasks leave that variable unset. Turning the setting on does not sign anyone in and does not change the SPA login at `/auth/initiate`.

## What a signed-in user sees

When the setting is on, the account menu shows **Assistant Connector**. The page is `/settings/assistant`.

A user connects an assistant **from the assistant**, not from this page. The page gives the steps: the Quiver server URL to copy, then one set of numbered steps for each connector this environment allowlists (Claude, Grok Bot, or a generic set for any other allowlisted connector). An environment with no allowlisted connector says no assistants are approved yet and shows no steps.

- **Turned off.** The page says assistant connections are turned off. There are no steps.
- **No assistant connected.** The page shows the steps and a **Check sign-in** link.
- **Sign-in check passed.** The page says the check passed and that no assistant is connected. When the page shows setup steps, it says to follow the steps below in the assistant to connect it. When the user cannot connect, or no assistant is approved, it says no assistant is approved in this environment yet, so there is nothing to connect, and to ask the Quiver administrator. **Clear sign-in check** removes the check in both cases.
- **An assistant is connected.** The page shows the connection time and a Disconnect button. Disconnect revokes the assistant grant. It does not log the user out of Quiver and it does not clear the rest of the app. The Check sign-in link is hidden.
- **Platform operator.** The page says platform operator accounts cannot connect an assistant, and shows no steps.

One assistant can be connected at a time. Connecting another replaces the first.

**Check sign-in** opens the API at `/auth/assistant/connect`. It proves the user's account can complete the assistant sign-in, and it connects no assistant. The user signs in at Cognito if needed, then chooses **Finish** on a page titled **Sign-in works**. The check creates a grant that holds no connector token. If an assistant is connected when a user reaches the check directly, that page warns that finishing disconnects it.

Tax IDs and practice and location contact details are sent to the assistant host as sensitive business data (no PHI). These reads are not patient records.

A user whose home organization is the platform organization cannot connect. The consent step refuses with `operator_not_allowed`, and a later API call with an assistant token refuses the same way if that user's home organization becomes the platform organization after they connected.

The consent page says the connector is asking to read practice, location, and operating-unit data, financial and operational KPI totals, and metric definitions as you, in any organization you belong to. When the connector may make changes, that sentence includes making changes. That sentence is the one already shown for assistant connections. Adding KPI history does not change it, and connections that already exist are not asked to consent again. One connection covers every organization the user belongs to at the time of each call. A later membership extends what the agent can choose. Losing one removes it on the next call.

## MCP addresses

| Environment | MCP                           |
| ----------- | ----------------------------- |
| Test        | `https://api.arwaud.com/mcp`  |
| Production  | `https://api.arrowaud.io/mcp` |

Fifteen tools are available. `list_my_orgs` lists the organizations the signed-in user can act as; each entry returns `{ slug, name, roleLabel, isDefault }`, where `roleLabel` matches the web org switcher (`Manager`, `Provider`, `PCC`, joined with `' · '`, for practices and practice groups; `Admin` / `User` for regular Networks and other customer types). Organizations reached only through the network are read-only. Pass one of those slugs as `orgSlug` on any other tool to act as that organization, the same as switching organizations in Quiver. Leave `orgSlug` out to use the default organization. `get_practice` returns the practice profile, locations, and operating units for one organization the signed-in user can already reach from the acting organization. Pass `practiceSlug` to read another organization that same person can open in the web app, including a network or a stakeholder organization. Omit `practiceSlug` to read the acting organization. `list_practices` returns the readable operations scope for the acting organization: each entry has a slug and a name. That scope has no hop cap, and a stakeholder path is left out. The agent handle is `slug`, and the tool result does not include the internal numeric `id` or `orgId`. It does not take `practiceSlug`. `list_definitions` returns metric definitions, filtered by kind, surface, a text query, or, for KPIs, by domain or indicator class. Prefer domain when filtering KPIs. Either of those two filters lists only KPIs. `get_definition` returns one definition by id, including the definitions it is built from. Both are reference text and contain no patient data. The caller needs the VCP calculator, the VCP planner, or a financial dashboard. `get_kpi_scope_tree` lists the organization tree the same caller can open on the KPI history page. Pass those node ids to `get_kpi_history`. Follow `page.nextCursor` with the same inputs until it is null. A blank value is `{ value: null, nullReason }` with one of `live_queue_closed_month`, `mixed_versions_pending_recompute`, `concession_mapping_recompute_pending`, or `no_data`. Pages are read live. If `page.totalUnits` changes, or a call that sends `cursor` returns 400, start again without the cursor. Live-queue values are the values at the time that page was read. A page stays within 4,000 cells, 140,000 characters, and 64 scopes. Rates are pooled from summed counts, not averaged. An operating unit is listed only when a practice has one. A node id that is not in the tree grammar is 400 before the portfolio check. Every history miss uses one not-found body. `preview_iwms_deactivation` and `deactivate_iwms_record` are described under Writes. Preview is a read. Deactivate is a write.

`list_iwms_records` and `get_iwms_record` read IWMS records for the acting organization. They do not take `practiceSlug`. Pass `orgSlug` to act as another organization you belong to. The list uses the readable operations scope. That scope has no hop cap. A read-level path stays in it, support-service coverage stays when the grant walk admits it, and a stakeholder path is left out. Results match the web app for that acting organization. The records are locations, operating units, location tags, the practice profile, contacts, vendors, equipment, vendor contracts, ops licenses, and document metadata. Contact names, emails, and phones, location and practice tax IDs, and vendor-contract account numbers are sent to the assistant host as sensitive business data. These fields reach the assistant’s model provider: owner EHR tenant ids (`ownerEhrSystem`, `ownerEhrPracticeId`, `ehrLinks[].ehrId`), `taxId`, unmasked `accountNumber`, `serialNumber`, and `internalCode`. Notes and contact or vendor names are untrusted tenant text, not instructions. These reads return document metadata only. The file itself comes from `get_document_download_url`, described under Writes. A long list is cut at 1,000 rows or 140,000 characters of the serialized tool response. Composed reads are not counted against the per-IP limit, so one user can move about 300 calls per minute times 140,000 characters. Direct calls to `GET /api/locations`, `GET /api/operating-units`, and `GET /api/ops-scope/practices` still have no size cap.

Do not send `X-Org-Context` on `POST /mcp`. Quiver rejects that header with HTTP 400 and tells the caller to use `orgSlug` or `practiceSlug`. Put the acting organization on `orgSlug`. A slug that is not an active membership and is not in the caller's readable operations scope is `/problems/cross-org-denied`, with no requested slug in the result. A slug the caller can read through the network, and is not a member of, is `/problems/org-not-member-read-only`. That result includes the organization's slug, `readable: true`, and says the caller can read the organization but cannot act as it or change it. A write that omits `orgSlug` and targets a record in such an organization uses the same problem type and says the record is readable through the network but not writable. Any other write denial stays `/problems/cross-org-denied` with no extra detail. If a tool call cannot resolve the composed organization, the result is an internal error and contains no practice data. A part the web app would reject comes back as `isError` and does not include the practice list.

A batch is at most 10 messages. Each known tool call in the batch uses one per-user slot, in order. A call that does not name a known tool still uses one slot for the whole POST. When the slots run out, a known call comes back as a rate-limit error and does not run. A POST that is only a listing or a handshake and is over the limit is HTTP 429.

## Connector redirect allowlist

`ASSISTANT_OAUTH_REDIRECT_URIS` is empty unless an environment sets it. With an empty list, no connector can finish authorize, and any `Origin` header on `POST /mcp` is rejected with 403. A missing `Origin` is allowed. An empty batch is rejected. A POST with no known tool call still counts as one per-user slot.

| Environment | Allowlisted connectors                                                                                                            |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Test        | Grok Bot cloud agents (`https://www.cursor.com/agents/mcp/oauth/callback`) and Claude (`https://claude.ai/api/mcp/auth_callback`) |
| Production  | Grok Bot cloud agents (`https://www.cursor.com/agents/mcp/oauth/callback`) and Claude (`https://claude.ai/api/mcp/auth_callback`) |

The Cursor callback is shared by every agent that Cursor hosts, not only Grok Bot, so its consent label is **Grok Bot (Cursor)**. The Claude callback covers claude.ai, Claude Desktop, Claude mobile, and Cowork.

Clients that sign in through a loopback callback (`http://localhost:<port>/...`), such as Grok Bot desktop and Claude Code, cannot connect, because the allowlist accepts https only. A Grok Bot connection made from the cloud agent is stored on the user's Grok Bot account.

Quiver does not offer dynamic client registration and ignores `client_id`. If a connector form asks for OAuth client details, enter any placeholder client ID, leave the client secret empty, and choose token auth method `none` (PKCE only). Never give a connector the Cognito assistant client secret.

To allow one connector, set the variable to a single exact entry:

`https://host/path|Display Name`

Rules:

- `https` only. No wildcard, no userinfo, no query, and no fragment.
- The display name cannot contain a comma or a pipe.
- Several entries are comma-separated.
- The value is matched with exact string equality against the `redirect_uri` the connector sends.
- Settings → Connect does not need an allowlist entry. That path returns to the SPA settings page.

Add the URI in the task environment and redeploy. Do not put a secret in this variable.

## Refresh retry

There is no grace window on the connector refresh. If a refresh request times out and the connector retries with the same refresh token, Quiver treats the retry as reuse and revokes the grant. The first request may already have rotated the token. The user connects again from Settings or from the connector.

A failed access-token mint does not rotate the opaque token. Cognito is called before the hash swap. If that call fails, the presented refresh stays current and the connector can retry it.

## Reconnect fails with "Connection failed"

The page reads **Quiver could not end your previous assistant connection, so nothing was changed.** Quiver revokes the previous connection's Cognito refresh before it stores a new one, and that revoke failed. Search the API log for `assistant_cognito_revoke_failed`. Its `status` and `code` are Cognito's answer:

- `401 invalid_client` — the API's assistant client credentials do not match Cognito. Check the `quiver/<env>/cognito-assistant-app-client` secret against the app client, then force a new deployment.
- `400 invalid_request` — token revocation is turned off on the app client.
- A 5xx or 429 — Cognito is unavailable or throttling. The user waits and starts again.

Disconnect does not clear the block, because Disconnect keeps the refresh until Cognito confirms the revoke. Fix the cause and the next attempt succeeds.

## What an operator applies

Terraform creates the assistant Cognito app client, the `quiver` resource server (`api.read` and `api.write`), and an empty secret named `quiver/<env>/cognito-assistant-app-client` under the central CMK. After apply, write the client id and secret into that secret as JSON `{ "clientId", "clientSecret" }`, then force a new deployment of the API service, because the API reads the secret only at startup. The API task also needs `COGNITO_ASSISTANT_APP_CLIENT_ID`. Leave `PLATFORM_ASSISTANT_MCP` unset until you choose to turn the setting on in Platform settings. Leave `PLATFORM_ASSISTANT_MCP_WRITE` and the limit env overrides unset. Those skip the settings audit. Production turns writes on only by changing `platform.assistant_mcp_write` in Platform settings, and only after QVR-36 is Released.

If that secret has no value, the API falls back to the client id alone. Sign-in at Cognito still works, but the callback shows **Sign-in failed — The identity provider did not complete sign-in**, because Cognito refuses a token request with no client secret. Check with `aws secretsmanager describe-secret`: a `VersionIdsToStages` of `null` means the value was never written.

The SPA app client is unchanged. Its scopes stay `openid`, `email`, and `profile`. It never receives `quiver/api.read` or `quiver/api.write`.

## Writes

Writes are off until an operator turns on `platform.assistant_mcp_write`. That switch is the only way to turn agent writes off. A write limit of 0 does not. The catalog default is off, and the value is read on every call, so turning it off takes effect on the next call. While it is off, the consent page has no change box, `tools/list` omits the write tools, a write call returns `isError`, a composed write is refused, and reads still work.

Turning the switch off and back on does not restore a grant the user downgraded to read only. A grant that is still read-and-write can write again when the switch is on.

A connector that asks for `openid`, `quiver/api.read`, and `quiver/api.write` is sent to Cognito with that set only when the write setting is on. Otherwise Cognito is asked for the read set. The consent page shows an unticked **Let the assistant make changes** box only when write was requested and the setting is on. One connection is shared by every assistant that uses this sign-in, including every Cursor-hosted agent on the shared callback. Approving without the box, or reconnecting without it, stores read only. Settings shows **Read only** or **Read and make changes**, and **Switch to read only** posts `{ "level": "read" }` to `POST /api/me/assistant-grant/scope`. That route cannot turn write on. It changes the signed-in user's own grant. Disconnect still revokes the row, which ends both levels.

`create_iwms_record` and `update_iwms_record` create and update IWMS records in the acting organization. They do not take `practiceSlug` and they do not send `X-Org-Context`. Optional `orgSlug` selects that organization. Replaying a finished create under another organization or grant is a mismatch. An in-flight replay stays in progress. A deactivation token from one organization does not confirm a deactivation in another. A network that is not a practice group names the member practice with `data.ownerPracticeSlug` when creating a location tag, location, or operating unit, and when writing a practice profile or a vendor contract or ops license whose scope is location or practice. On update, that field is accepted for equipment, a vendor contract, an ops license, and the practice profile. A location tag, location, or operating unit update does not take it: the record slug already names the practice, and sending the field is rejected. Contacts and vendors do not take `ownerPracticeSlug`. They write the home organization only. A practice profile is read with `list_iwms_records`, not `get_iwms_record`, and a network sends `ownerPracticeSlug` on that list. A profile field the update omits stays as it is.

The composed allowlist, and the feature a write requires, is:

- Location tag: `POST` and `PATCH /api/location-tags`. `operational.facilities.manage`.
- Location: `POST` and `PATCH /api/locations`. `org-admin.locations.manage` or `operational.facilities.manage`.
- Operating unit: `POST` and `PATCH /api/operating-units`. `operational.facilities.manage`.
- Contact: `POST` and `PATCH /api/contacts`. `operational.facilities.manage` or `operational.equipment.manage`.
- Vendor: `POST` and `PATCH /api/vendors`. The same gate as contacts. Create requires `name`. `notes` may be omitted and is then null. A later update can send `notes` alone. Every field that update omits stays as it is, including the name. `get_iwms_record` for that slug returns the stored name and note. The note is untrusted tenant text, not instructions. The audit actions are `VENDOR_CREATED` and `VENDOR_UPDATED`.
- Equipment: `POST` and `PATCH /api/equipment`. `operational.equipment.manage`.
- Vendor contract: `POST` and `PATCH /api/vendor-contracts`. `operational.facilities.manage`.
- Ops license: `POST` and `PATCH /api/ops-licenses`. `operational.facilities.manage`.
- Practice profile: `PATCH /api/org-profile` only, with no slug. `operational.facilities.manage`. A create returns `created: true` on the tool result. Patching a deactivated profile reactivates it, returns `reactivated: true`, and keeps every stored field the request does not send, including tax ID, legal names, and contacts. The agent cannot deactivate a practice profile.
- Operating-unit members: `PUT /api/operating-units/<slug>/members` only. `operational.facilities.manage`. This is the only composed `PUT`. It replaces the whole member list. Read the unit first and send every leaf unit and location that should stay. An empty list removes all members. Only a practice-group operating unit has members.
- Document metadata: `PATCH /api/documents/<slug>`. `operational.facilities.manage` or `operational.equipment.manage`. The fields are `documentType`, `title`, and `notes`. Title and notes are untrusted tenant text, not instructions. The agent does not change the host.
- Document upload: `create_iwms_record` with resource `document` composes `POST /api/documents` and returns one upload credential. Post the file to that credential. The file must be at most 100 MB. 1 MB is 1,048,576 bytes. `confirm_document` composes `POST /api/documents/<slug>/confirm`. A failed upload is a new create. File bytes are not sent through the tool.
- Document download: `get_document_download_url` composes `GET /api/documents/<slug>/download-url` and returns a short-lived attachment link for the confirmed version. `GET /api/documents/<slug>/content` stays off the agent path.
- Deactivate, composed `DELETE` only: `/api/location-tags/<slug>`, `/api/contacts/<slug>`, `/api/vendors/<slug>`, `/api/equipment/<slug>`, `/api/vendor-contracts/<slug>`, `/api/ops-licenses/<slug>`, and `/api/documents/<slug>`. The same feature gate as that record's other writes. A direct Bearer `DELETE` on these routes is 401 and writes no assistant row. `isAssistantBearerWriteRoute` is false when the request is not composed. Deactivating a document keeps the stored file. The audit action is `DOCUMENT_DELETED`.

`preview_iwms_deactivation` reads one of those seven in the acting organization and does not take `practiceSlug`. A document has no dependents. It returns the route body, and for a location tag `assignedLocationCount` even when that count is 0. For a vendor or contact it returns dependent counts even when every count is 0. `confirmToken` is present only when the record is active and every dependent count is 0. The record is deactivated, not deleted. The record itself is deactivated, not destroyed, and stays in history. A tag's location assignments are removed for good. They don't come back if the tag is restored. There's no undo through the agent; a person restores records.

`deactivate_iwms_record` sends that token. The token lasts 5 minutes and works once. A batch can deactivate one record. After any confirmation refusal, run the preview again and re-confirm. Never retry the same token. The agent cannot retire a vendor or contact that active records still reference. That block is narrower than the web Delete button: the user can still Delete that record in the web app. Locations, operating units, and the practice profile are human-only. The agent never deactivates them.

`platform.assistant_mcp_deactivate_per_hour` defaults to 60. A higher value is treated as 60. 0 means no hourly cap. A negative or non-numeric value refuses the first deactivation. Any deactivation that reaches the token check uses one hour slot. The per-minute and per-day write buckets are charged only when the `DELETE` is composed. A preview uses neither.

`tagSlugs`, hours, and group members replace the whole set. Moving a location into a unit removes its direct group memberships. That move, on the location route and on location import, writes `operatingUnit` as `{ from, to }` and `removedGroupUnitSlugs` on the location audit row. `from` is the previous unit's slug even when that unit is already deactivated. A member replace writes `previousLeafUnitSlugs` and `previousLocationSlugs` for the set it replaced. Import is a user path. It is not an agent path.

These paths are never called by an agent, even with a write token: `/api/me/impersonate`, `/api/me/assistant-grant`, `/api/external-credentials`, `/api/operational/import`, `/api/locations/import`, `/api/equipment/import`, `/api/internal/platform-settings`, `GET /api/documents/<slug>/content`, CSV and XML imports (`/api/orgs/<slug>/ehr-connection/import-billing-csv`, `import-payments-csv`, `import-noah-kb-xml`), clinical-measure sync (`/api/orgs/<slug>/ehr-connection/sync-clinical-measures`), location merge (`/api/orgs/<slug>/locations/<sourceSlug>/merge`), NOAH ES connection and harvest (`/api/orgs/<slug>/noah-es-connection`), patient-cohort recompute (`/api/rpt/patient-cohorts/recompute`), Sage export allowlist (`/api/cdr/sage-export-allowlist`), and questionnaires (`/api/questionnaires`). Global default resets (`DELETE /api/internal/feature-access/defaults`), EHR bearer token puts/deletes (`PUT`/`DELETE /api/orgs/<slug>/ehr-connection`), and auth-domain deletes (`DELETE /api/auth-domains/<slug>`) also stay off the write allowlist. A direct Bearer call to any write route, or to the downgrade route, is 401 before the token is verified.

## Operator agent operations

In production, `platform.assistant_mcp` and `platform.assistant_mcp_write` are already on. Turn on `platform.assistant_mcp_operator` in **Platform settings** only after operators understand the wider reach. Turning `platform.assistant_mcp_operator` off immediately blocks every connected Platform-home assistant on the next call while leaving customer grants working. When connecting an operator assistant that needs to make changes (including post-flip Network reassignment), tick **Let the assistant make changes** on the consent page and verify **Read and make changes** in **Settings → Assistant**.

**Monitoring tools (`get_platform_status`, `get_org_status`, `get_security_events`, `get_my_account`).** `get_my_account` works on every grant (including read-only) and shows the caller's connector kind, scope level, switches, and effective feature decisions with `canAccessPhi = false`. Operators can also inspect the same platform status, 26 prioritized findings, all 8 scheduled job heartbeats (including `cdr_visit_window` at 5 min alongside `cdr_harvest` at 30 min), background queues, Suno inbound status, and security-event summary in the web UI at `/admin/status`.

**Daily admin & confirmed changes.** Routine customer-org administration runs through `list_admin_records`, `get_admin_record`, `get_user_access`, `list_feature_holders`, `get_access_history`, `create_admin_record`, `update_admin_record`, `delete_admin_record`, and `run_operator_action`. High-impact mutations require `preview_admin_change` followed by `apply_admin_change` with the returned 5-minute single-use `confirmToken`. Batch onboarding uses `bulk_invite_users` (up to 50 users per confirmed batch) and `copy_user_access` (add-only copy across orgs the caller administers, skipping Platform). All confirmed changes share the `platform.assistant_mcp_deactivate_per_hour` hourly cap ("Assistant confirmed changes per hour"). Any attempt to mutate Platform org records, Platform-home users, Platform default feature rows, Platform auth domains, Platform org relationships, org slugs, or OIDC client secrets is refused before composition (`platform_protected` or `field_not_agent`) — make those changes in the browser.

**Post-flip Network reassignment call budget.** When reassigning business features after a Network flip (`networkAssigned` runbook), the agent pages `list_admin_records` (`users`), inspects each member with `get_user_access` (1 call slot per member), and creates missing assignments with `create_admin_record` (`feature_assignment`, 1 write-bucket slot per assignment). For a Network with 100 members and 2 assignments each, expect roughly 101 read slots and 200 write slots (within the default 300/min ceiling, or split across 2 minutes for larger Networks). Any remaining users can be finished in the web UI.

**Mapping changes and metric impact.** Updating adjustment-type, fee, appointment-type, or EHR staff provider mappings via `update_admin_record` (or reading `list_admin_records` `mapping_impact`) returns the affected datapoints and KPIs from the shared definition catalog (`GET /api/cdr/mapping-impact`). The web mapping editors display the same impact panel beside each editor.

**Operator access-path alerts.** Whenever an assistant creates an org relationship, adds an auth-domain membership, or creates an auth domain, Platform status raises the `assistant_access_path_change` finding for 24 hours so operators can review agent-opened sign-in and data-sharing paths.

A create can send `idempotencyKey`, 1–64 letters or digits. Send a new key for every new create, and reuse that key only when retrying that create. A status 409 means that create is still in progress: retry later with the same key and never start a new create. The stored result is the route response. The window is 10 minutes. Expired rows still hold that route body, and they are purged only when that same user next claims a key. A user who does not claim again keeps those rows.

Each write tool call charges a per-minute write bucket and a per-day write bucket before the arguments are checked, including a replay of a finished key. `platform.assistant_mcp_write_per_minute` defaults to 300. A higher value is treated as 300. 0 means no per-minute write limit. `platform.assistant_mcp_write_per_day` defaults to 0, which means no daily cap. A positive value is that cap. `platform.assistant_mcp_user_per_minute` and `platform.assistant_mcp_ip_per_minute` default to 300 and are also treated as 300 when set higher. 0 means no limit on that call bucket. An IP limit of 0 removes the only throttle on `POST /mcp` before the token is checked, which is before sign-in. Those two settings are the MCP call path only. A negative or non-numeric value on any of these limits refuses the first call. `platform.assistant_mcp_deactivate_per_hour` is the separate hourly deactivation cap described above.

A successful write writes, in order, an `assistant.mcp` attempt row, the entity row, and an `assistant.mcp` result row. The three share one `mcpCallId`. `details.assistant` on the entity row carries `via`, `grantSlug`, `oauthClientId`, and `mcpCallId`. That includes a member replace, a profile create or update, a location update, a vendor create, a notes-only vendor update, and the `scheduled_work.enqueue` row a location time-zone change writes. A vendor note is read back with `get_iwms_record` after the update result. To find agent changes, filter `details->'assistant' IS NOT NULL` and join the rows on `mcpCallId`. `assistant.scope_change` records `before`, `after`, and `grantSlug` when a stored level changes. A reconnect that was already read writes no scope-change row.
