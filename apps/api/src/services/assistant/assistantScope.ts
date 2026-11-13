export const ASSISTANT_READ_SCOPE = 'openid quiver/api.read'
export const ASSISTANT_READ_WRITE_SCOPE = 'openid quiver/api.read quiver/api.write'

export type AssistantScopeLevel = 'read' | 'read_write'

/** Cognito is asked for write only when the connector requested it and the setting is on. */
export function cognitoAuthorizeScope(requestedWrite: boolean, writeSettingOn: boolean): string {
  return requestedWrite && writeSettingOn ? ASSISTANT_READ_WRITE_SCOPE : ASSISTANT_READ_SCOPE
}

/**
 * `read_write` needs the tick, a write scope on the Cognito token, and the
 * write setting. A settings sign-in check and a reconnect without the tick stay `read`.
 * The grant never exceeds the set the connector requested.
 */
export function grantScopeLevel(input: {
  ticked: boolean
  tokenHasWrite: boolean
  connectorRequestedWrite: boolean
  writeSettingOn: boolean
  settingsFlow: boolean
}): AssistantScopeLevel {
  if (input.settingsFlow) return 'read'
  if (!input.ticked || !input.tokenHasWrite || !input.connectorRequestedWrite) return 'read'
  if (!input.writeSettingOn) return 'read'
  return 'read_write'
}

export function assistantTokenScope(level: AssistantScopeLevel | null | undefined): string {
  return level === 'read_write' ? ASSISTANT_READ_WRITE_SCOPE : ASSISTANT_READ_SCOPE
}
