import type { AssistantConnector, AssistantConnectorKind } from '@quiver/types'
import type { AssistantRedirectEntry } from '../../config/env'

/**
 * Callback URIs of the assistants the settings page has setup steps for. This names a
 * callback; it never allows one. Only `ASSISTANT_OAUTH_REDIRECT_URIS` allows a callback.
 *
 * - Claude: one callback for claude.ai, Claude Desktop, Claude mobile, and Cowork.
 * - Grok Bot: the Cursor cloud-agent callback. Every agent Cursor hosts shares it, so the
 *   allowlist label should name Cursor too.
 *
 * Loopback callbacks (Claude Code, Grok Bot desktop) are not listed. The allowlist is
 * https only, so they cannot connect.
 */
const KNOWN_CALLBACKS: ReadonlyMap<string, Exclude<AssistantConnectorKind, 'other'>> = new Map([
  ['https://claude.ai/api/mcp/auth_callback', 'claude'],
  ['https://www.cursor.com/agents/mcp/oauth/callback', 'grok_bot'],
])

/** Allowlist entries as the settings page shows them. The callback URI stays server-side. */
export function assistantConnectorsFrom(
  entries: readonly AssistantRedirectEntry[],
): AssistantConnector[] {
  return entries.map((entry) => ({
    kind: KNOWN_CALLBACKS.get(entry.uri) ?? 'other',
    name: entry.displayName,
  }))
}

/** Resolve the closed connector kind for an OAuth redirect URI at consent approval (R8). */
export function connectorKindForRedirectUri(uri: string): AssistantConnectorKind {
  return KNOWN_CALLBACKS.get(uri) ?? 'other'
}
