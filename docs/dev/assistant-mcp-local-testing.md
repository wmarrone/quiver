# Assistant MCP — local testing

How to run a local MCP server and call the assistant tools from a PowerShell terminal. This is a developer checklist, not a contract. Behavior lives in [`assistant-mcp-operations.md`](../assistant-mcp-operations.md) and [ADR-0018](../adr/0018-assistant-oauth-broker.md).

## Two ways to get a token

| Script                                                    | Port                         | Token                                                                    | Use it when                                                                     |
| --------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| `dev:assistant-local` (`scripts/devLocalAssistantMcp.ts`) | 3010                         | Signed with a throwaway key that only this process accepts               | Most local testing. No connector, no Cognito refresh.                           |
| `dev:assistant-token` (`scripts/devAssistantToken.ts`)    | 3000 (the normal dev server) | A real Cognito access token, minted from the refresh on the user's grant | Checking the real Cognito path. The user must have connected an assistant once. |

The rest of this page uses `dev:assistant-local`.

## Prerequisites

- `apps/api/.env` points at your dev database and sets `NODE_ENV=development`. Both scripts refuse any other `NODE_ENV`.
- The assistant setting is on: either `PLATFORM_ASSISTANT_MCP=true` in `.env`, or `platform.assistant_mcp` set to `true` in Platform settings.
- The AWS credentials the dev API uses are available. The script reads KMS and Secrets Manager the same way the API does.
- The test user has a `cognito_sub`, is not deactivated, and is not in the platform org.
- The test user's org has the features the IWMS routes require. See [Feature gates](#feature-gates).

## 1. Start the local server

From `c:\ArrowDev\quiver`:

```powershell
pnpm --filter @quiver/api dev:assistant-local -- --user <email>
```

It prints:

```text
local_assistant_mcp=http://localhost:3010/mcp
grant_slug=<slug>
grant_status=active
grant_scope=read
write_setting=unchanged
user=<email>
access_token=<token>
```

The script writes or refreshes an active grant for that user under the client id `local-dev-assistant`. Every start makes a new signing key and bumps the grant, so a token from an earlier run stops working.

The process loads the code once at startup. Restart it (Ctrl+C, then the same command) after pulling or editing API code.

Check that this process, not a leftover one, owns the port. `StartTime` should be the time you just started it:

```powershell
Get-NetTCPConnection -LocalPort 3010 -State Listen | % { Get-Process -Id $_.OwningProcess | Select Id, StartTime }
```

If an older process holds the port, stop it with `Stop-Process -Id <id>` and start the script again.

## 2. Set up a second terminal

Open a second terminal and paste the token the script printed. Rebuild `$H` every time the token changes; it captures the token's value, not the variable.

```powershell
$TOKEN = '<access_token>'
$H = @{ Authorization = "Bearer $TOKEN"; 'Content-Type' = 'application/json' }

function Mcp([string]$Body) {
  Invoke-RestMethod -Method Post -Uri http://localhost:3010/mcp -Headers $H -Body $Body | ConvertTo-Json -Depth 12
}

function McpCall([string]$Name, [hashtable]$ToolArgs = @{}) {
  $body = @{ jsonrpc = '2.0'; id = 1; method = 'tools/call'; params = @{ name = $Name; arguments = $ToolArgs } } | ConvertTo-Json -Depth 8 -Compress
  (Invoke-RestMethod -Method Post -Uri http://localhost:3010/mcp -Headers $H -Body $body).result
}
```

Defining a function prints nothing. Call it to send a request.

Do not name a PowerShell parameter `$args`. It is an automatic variable, and the tool arguments silently go missing.

## 3. List the tools

```powershell
Mcp '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

Expect `list_my_orgs` first, then `get_practice`, `list_practices`, `list_definitions`, `get_definition`, `list_iwms_records`, and `get_iwms_record`.

If the request fails, `Invoke-RestMethod` throws instead of printing the body. To see the status and problem:

```powershell
try { Mcp '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' } catch { $_.Exception.Response.StatusCode.value__; $_.ErrorDetails.Message }
```

## 4. Read every IWMS resource

```powershell
foreach ($r in 'location','operating_unit','location_tag','org_profile','contact','vendor','equipment','vendor_contract','ops_license','document') {
  $res = McpCall 'list_iwms_records' @{ resource = $r }
  $b = $res.structuredContent.body
  $count = if ($b -is [array]) { $b.Count } else { '(object)' }
  $err = if ($res.isError) { $res.structuredContent | ConvertTo-Json -Compress -Depth 5 } else { '' }
  "{0,-16} isError={1,-5} rows={2,-6} {3}" -f $r, $res.isError, $count, $err
}
```

The tool payload is in `structuredContent`. `content` is always an empty array. On success, `structuredContent.body` is the same body the web app route returns, and `truncated` says whether the list hit the row or size cap.

What to expect:

- `isError=False` with the same row count the web app shows that user. Zero rows is a success, not an error.
- `org_profile` returns an object, not an array. Read it with `list_iwms_records`, not `get_iwms_record`. For a user whose home org is a Network that is not a practice group, omit `ownerPracticeSlug` and it is a 400 `isError` ("ownerPracticeSlug is required..."). Send `ownerPracticeSlug` set to a member practice slug.
- `document` with neither `hostType` nor `hostSlug` lists the org-wide registry. Passing only one of the two is a 400. To read one host's documents:

  ```powershell
  McpCall 'list_iwms_records' @{ resource = 'document'; hostType = 'location'; hostSlug = '<location slug>' } | ConvertTo-Json -Depth 8 -Compress
  ```

- A 403 with "You do not have access to this capability" is the route's feature gate. See [Feature gates](#feature-gates).

## 5. Read one record

```powershell
$tag = (McpCall 'list_iwms_records' @{ resource = 'location_tag' }).structuredContent.body[0].slug
$tag
McpCall 'get_iwms_record' @{ resource = 'location_tag'; slug = $tag } | ConvertTo-Json -Depth 6 -Compress
McpCall 'get_iwms_record' @{ resource = 'location_tag'; slug = 'zzzzzzzz' } | ConvertTo-Json -Depth 6 -Compress
```

The first `get` returns the record with `"isError":false`. The made-up slug returns `isError` with a 404 problem. If `$tag` is blank the user has no tags; use another resource, such as `location`.

A slug that fails the input schema (for example an empty string or one with punctuation) returns `{"error":"The IWMS arguments were rejected."}` and never reaches the route.

## 6. Direct Bearer writes are refused

An assistant token cannot call a write route directly. Every request below returns 401 before the token is checked:

```powershell
foreach ($req in @(
  @('POST',   'http://localhost:3010/api/location-tags'),
  @('PATCH',  'http://localhost:3010/api/location-tags/abc123'),
  @('DELETE', 'http://localhost:3010/api/location-tags/abc123'),
  @('POST',   'http://localhost:3010/api/users'),
  @('DELETE', 'http://localhost:3010/api/me/assistant-grant')
)) {
  try { Invoke-WebRequest -Method $req[0] -Uri $req[1] -Headers $H -Body '{}' | Out-Null; "$($req[0]) $($req[1]) -> 2xx (unexpected)" }
  catch { "$($req[0]) $($req[1]) -> $($_.Exception.Response.StatusCode.value__)" }
}
```

`tools/list` includes `create_iwms_record` and `update_iwms_record` only while the grant may write and `platform.assistant_mcp_write` is on. The examples are in [Writes](#writes). Direct Bearer calls to the write routes stay 401. The gate names and the write audit rows are also covered by `tests/integration/assistant/assistantWriteGate.test.ts`.

## 7. Check the audit rows

Every row written while an assistant token is the caller carries `details.assistant`. Run against the dev database:

```sql
SELECT id, action, request_method, request_path,
       JSON_UNQUOTE(JSON_EXTRACT(details, '$.reason')) AS reason,
       JSON_EXTRACT(details, '$.assistant') AS assistant,
       created_at
FROM audit_log
WHERE created_at > NOW() - INTERVAL 30 MINUTE
ORDER BY id DESC
LIMIT 30;
```

Expect one `assistant.mcp` row per tool call, with `assistant` set to `{"via": "mcp", "grantSlug": "<slug>", "oauthClientId": "local-dev-assistant"}`. A route denial inside a tool call (for example a feature gate) adds its own `AUTHZ_FORBIDDEN` row with the same `assistant` value. `mcpCallId` appears only on rows from composed writes.

A rejected token writes a `LOGIN_FAILURE` row with no `assistant` value. Its `reason` says why.

From PowerShell, pass each `mysql` option in long form and quoted, or PowerShell splits them:

```powershell
$q = "SELECT id, action, JSON_UNQUOTE(JSON_EXTRACT(details,'$.reason')) reason FROM audit_log ORDER BY id DESC LIMIT 10"
& "C:\Program Files\MySQL\MySQL Server 8.4\bin\mysql.exe" "--host=127.0.0.1" "--port=3306" "--user=<db user>" "--password=<db password>" "--database=<dev db>" "--table" "--execute=$q"
```

## Feature gates

Each IWMS route requires at least one feature for the caller's role in the caller's org. Reads on locations, operating units, and location tags also accept `vcp.planner`. Writes do not. Location writes also accept `org-admin.locations.manage`. Operating-unit writes, including `PUT .../members`, and location-tag writes require `operational.facilities.manage`.

| Route                                                            | Read                                                                           | Write                                                             |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| `/api/locations`                                                 | `org-admin.locations.manage`, `operational.facilities.manage`, `vcp.planner`   | `org-admin.locations.manage` or `operational.facilities.manage`   |
| `/api/operating-units`, `/api/location-tags`                     | `operational.facilities.manage`, `operational.equipment.manage`, `vcp.planner` | `operational.facilities.manage`                                   |
| `/api/contacts`, `/api/vendors`, `/api/documents`                | `operational.facilities.manage`, `operational.equipment.manage`                | `operational.facilities.manage` or `operational.equipment.manage` |
| `/api/org-profile`, `/api/vendor-contracts`, `/api/ops-licenses` | `operational.facilities.manage`                                                | `operational.facilities.manage`                                   |
| `/api/equipment`                                                 | `operational.equipment.manage`                                                 | `operational.equipment.manage`                                    |

The web app refuses the same user the same way, so a 403 here is not an assistant bug. To see what the user's org has:

```sql
SELECT u.id, u.email, m.org_id, m.is_admin
FROM user u JOIN user_org_membership m ON m.user_id = u.id
WHERE u.email = '<email>';

SELECT role_key, feature_key, enabled
FROM org_feature_grant
WHERE org_id = <org id>
ORDER BY feature_key, role_key;
```

To turn them on in a local dev database only (prefer the web app's feature settings when you want the change audited):

```sql
UPDATE org_feature_grant
SET enabled = 1
WHERE org_id = <org id>
  AND role_key IN ('org_admin', 'org_user')
  AND feature_key IN ('operational.facilities.manage', 'operational.equipment.manage', 'org-admin.locations.manage');
```

Features are read on every request, so the local server does not need a restart.

## Grok Bot Access

This section shows how a Grok Bot ran these checks on a developer's Windows machine. Grok Bot runs PowerShell on a connected computer, and each command runs in a fresh session. Two things follow from that.

- Grok Bot's file access is limited to the user folder (`$env:USERPROFILE`). It follows junctions and symlinks to their real location, so it can run commands in `c:\ArrowDev\quiver` but can't use a link to it as a workspace. Give it a working folder under the user folder, such as `$env:USERPROFILE\mcp-assistant`.
- Variables don't carry over from one command to the next. Every command below reads the token from a file again instead of reusing `$TOKEN`.

### Hand over the token

Start the server yourself (step 1). Then paste only the `access_token` value into `$env:USERPROFILE\mcp-assistant\token.txt`. Keep it out of chat. Grok Bot reads the file on every call. When you restart the server, replace the file's contents with the new token.

### Check the port owner and the branch

```powershell
Get-NetTCPConnection -LocalPort 3010,3000 -State Listen | Select LocalPort, OwningProcess
Get-CimInstance Win32_Process | ? { $_.CommandLine -match 'devLocalAssistantMcp' } | Select ProcessId, CreationDate
cd c:\ArrowDev\quiver; git branch --show-current; git log --oneline -3
```

### List the tools with `curl.exe`

PowerShell strips the double quotes from inline JSON passed to `curl.exe -d`. Write the request body to a file and send it with `--data-binary`:

```powershell
cd "$env:USERPROFILE\mcp-assistant"
$TOKEN = (Get-Content token.txt -Raw).Trim()
'{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | Set-Content -NoNewline -Encoding ascii rpc-tmp.json
$r = curl.exe -s -X POST http://localhost:3010/mcp `
  -H "Authorization: Bearer $TOKEN" `
  -H "Content-Type: application/json" `
  -H "Accept: application/json, text/event-stream" `
  -H "MCP-Protocol-Version: 2025-06-18" `
  --data-binary "@rpc-tmp.json"
($r | ConvertFrom-Json).result.tools | % {
  "{0} | args: {1} | required: {2}" -f $_.name, (($_.inputSchema.properties.PSObject.Properties.Name) -join ','), ($_.inputSchema.required -join ',')
}
```

To see the status and the problem body when a call fails, run the same `curl.exe` with `-i` instead of `-s`.

### Call a tool and probe the write routes

```powershell
cd "$env:USERPROFILE\mcp-assistant"
$TOKEN = (Get-Content token.txt -Raw).Trim()
$H = @{ Authorization = "Bearer $TOKEN"; 'Content-Type' = 'application/json' }

foreach ($res in 'location','location_tag','equipment') {
  $b = @{ jsonrpc = '2.0'; id = 2; method = 'tools/call'; params = @{ name = 'list_iwms_records'; arguments = @{ resource = $res } } } | ConvertTo-Json -Depth 8 -Compress
  $r = (Invoke-RestMethod -Method Post -Uri http://localhost:3010/mcp -Headers $H -Body $b).result
  $sc = $r.structuredContent | ConvertTo-Json -Compress -Depth 4
  "$res isError=$($r.isError) content=$($r.content.Count) " + $sc.Substring(0, [Math]::Min(160, $sc.Length))
}

foreach ($req in @(@('POST','/api/location-tags'), @('PATCH','/api/location-tags/abc123'), @('DELETE','/api/location-tags/abc123'), @('POST','/api/users'), @('DELETE','/api/me/assistant-grant'))) {
  try { Invoke-WebRequest -UseBasicParsing -Method $req[0] -Uri ("http://localhost:3010" + $req[1]) -Headers $H -Body '{}' | Out-Null; "$($req[0]) $($req[1]) -> 2xx (unexpected)" }
  catch { "$($req[0]) $($req[1]) -> $($_.Exception.Response.StatusCode.value__)" }
}
```

Expect `isError=False` and `content=0` on the reads, and 401 on every write route.

### Common Grok Bot mistakes

- A 401 "Bearer token required" from Grok Bot usually means `$TOKEN` was empty because the command didn't read `token.txt` again.
- A 401 "The access token was rejected" means the token is from an earlier run. Update `token.txt`.
- Paths with an apostrophe, such as `C:\Users\Jane O'Neil`, break single-quoted strings. Use double quotes or `$env:USERPROFILE`.

## Writes

Start the local server with `--write`. That signs a `quiver/api.write` token, stores the grant as `read_write`, and turns on `platform.assistant_mcp_write` in the database. Leave `PLATFORM_ASSISTANT_MCP_WRITE` unset so the database value is what the server reads.

```powershell
pnpm --filter @quiver/api dev:assistant-local -- --user mcp.tester@dev.arwaud.com --write
```

In a second terminal, after copying the printed token into `$TOKEN` and rebuilding `$H` as in step 2, list the practices in the caller's home org. `mcp.tester@dev.arwaud.com` is a Network user, so a location tag has to name one of those practices.

```powershell
$list = '{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"list_practices","arguments":{}}}'
Invoke-RestMethod -Method Post -Uri http://localhost:3010/mcp -Headers $H -Body $list |
  Select-Object -ExpandProperty result |
  ConvertTo-Json -Depth 6
```

Expect `isError` false and a `practices` array. One sample slug from that list is `smpl2skjtxl4vfk`. A create that omits `ownerPracticeSlug` returns `isError` true with status 400, type `/problems/bad-request`, and a detail that tells the agent to set `ownerPracticeSlug`. The placeholder text `<practice slug>` never reaches the route: the tool names `ownerPracticeSlug` in the rejection.

```powershell
$create = '{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"create_iwms_record","arguments":{"resource":"location_tag","idempotencyKey":"localcreate02","data":{"name":"Local tag","ownerPracticeSlug":"smpl2skjtxl4vfk"}}}}'
$created = Invoke-RestMethod -Method Post -Uri http://localhost:3010/mcp -Headers $H -Body $create
$created.result | ConvertTo-Json -Depth 8
$tagSlug = $created.result.structuredContent.body.slug
```

Expect `isError` false. `structuredContent.body` is the location-tag route body: `slug`, `name` `Local tag`, and `ownerOrgSlug` `smpl2skjtxl4vfk`.

Send that same body again. The stored result comes back with the same slug, and a second tag is not created.

```powershell
$replay = '{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"create_iwms_record","arguments":{"resource":"location_tag","idempotencyKey":"localcreate02","data":{"name":"Local tag","ownerPracticeSlug":"smpl2skjtxl4vfk"}}}}'
Invoke-RestMethod -Method Post -Uri http://localhost:3010/mcp -Headers $H -Body $replay |
  Select-Object -ExpandProperty result |
  ConvertTo-Json -Depth 6
```

The same key with a different name does not compose. Expect `isError` true, status 422, and type `/problems/idempotency-mismatch`.

```powershell
$mismatch = '{"jsonrpc":"2.0","id":8,"method":"tools/call","params":{"name":"create_iwms_record","arguments":{"resource":"location_tag","idempotencyKey":"localcreate02","data":{"name":"Other tag","ownerPracticeSlug":"smpl2skjtxl4vfk"}}}}'
Invoke-RestMethod -Method Post -Uri http://localhost:3010/mcp -Headers $H -Body $mismatch |
  Select-Object -ExpandProperty result |
  ConvertTo-Json -Depth 6
```

Rename the tag from `$tagSlug`. An update does not take an idempotency key.

```powershell
$update = @{
  jsonrpc = '2.0'
  id = 9
  method = 'tools/call'
  params = @{
    name = 'update_iwms_record'
    arguments = @{
      resource = 'location_tag'
      slug = $tagSlug
      data = @{ name = 'Local tag renamed' }
    }
  }
} | ConvertTo-Json -Depth 8 -Compress
Invoke-RestMethod -Method Post -Uri http://localhost:3010/mcp -Headers $H -Body $update |
  Select-Object -ExpandProperty result |
  ConvertTo-Json -Depth 6
```

Expect `isError` false, the same slug, and `name` `Local tag renamed`.

`tools/list` includes `create_iwms_record` and `update_iwms_record` only while that token's grant may write and the write setting is on. A direct `POST /api/location-tags` with the token stays 401. A start without `--write` puts this local grant back to read only, and a create then returns `isError` with `This connection cannot make changes.` The write setting stays on until `platform.assistant_mcp_write` is turned off in Platform settings.

On the dev server at port 3000, a session cookie can downgrade the grant. Writes from the assistant then fail until the user connects again and ticks the consent box:

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/me/assistant-grant/scope -Headers @{ Cookie = '<session cookie>' } -ContentType 'application/json' -Body '{"level":"read"}'
```

## Troubleshooting

| Symptom                                                                 | Cause                                                               | Fix                                                                        |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `Mcp` or `McpCall` "is not recognized"                                  | The function was not defined in this terminal                       | Paste the definitions from step 2                                          |
| A command prints nothing                                                | Only a function was defined                                         | Call it                                                                    |
| 401 "The access token was rejected", `LOGIN_FAILURE` reason `bad_token` | A stale process owns port 3010, or the token is from an earlier run | Check the port owner, restart the script, update `$TOKEN` and rebuild `$H` |
| 401 with reason `grant_revoked`                                         | Another run or a Disconnect replaced the grant                      | Restart the script and use its new token                                   |
| 401 with reason `flag_off`                                              | The assistant setting is off                                        | Set `PLATFORM_ASSISTANT_MCP=true` or turn on `platform.assistant_mcp`      |
| 403 "You do not have access to this capability"                         | Feature gate                                                        | See [Feature gates](#feature-gates)                                        |
| 400 on `POST /mcp`                                                      | An `X-Org-Context` header was sent                                  | Remove it. IWMS tools read the home org only                               |
| `{"error":"The IWMS arguments were rejected."}`                         | Input failed the tool schema                                        | Check the resource name and slug format in `tools/list`                    |
