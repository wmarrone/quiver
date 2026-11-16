import { describe, expect, it } from 'vitest'
import { cognitoAuthorizeScope, grantScopeLevel } from '../assistantScope'

describe('assistant scope consent', () => {
  it('asks Cognito for write only when the connector requested it and the setting is on', () => {
    expect(cognitoAuthorizeScope(true, true)).toBe('openid quiver/api.read quiver/api.write')
    expect(cognitoAuthorizeScope(true, false)).toBe('openid quiver/api.read')
    expect(cognitoAuthorizeScope(false, true)).toBe('openid quiver/api.read')
  })

  it('stores read_write only when the tick, the token, the request, and the setting all hold', () => {
    const ready = {
      ticked: true,
      tokenHasWrite: true,
      connectorRequestedWrite: true,
      writeSettingOn: true,
      settingsFlow: false,
    }
    expect(grantScopeLevel(ready)).toBe('read_write')
    expect(grantScopeLevel({ ...ready, ticked: false })).toBe('read')
    expect(grantScopeLevel({ ...ready, tokenHasWrite: false })).toBe('read')
    expect(grantScopeLevel({ ...ready, connectorRequestedWrite: false })).toBe('read')
    expect(grantScopeLevel({ ...ready, writeSettingOn: false })).toBe('read')
    expect(grantScopeLevel({ ...ready, settingsFlow: true })).toBe('read')
  })
})
