import type { Request } from 'express'
import { getApiPublicBaseUrl } from '../config/env'

async function scopesSupported(writeOn: (() => Promise<boolean>) | undefined): Promise<string[]> {
  const scopes = ['openid', 'quiver/api.read']
  if (writeOn == null) return scopes
  try {
    if ((await writeOn()) === true) scopes.push('quiver/api.write')
  } catch {
    return scopes
  }
  return scopes
}

export async function assistantProtectedResourceMetadata(
  req: Request,
  writeOn: (() => Promise<boolean>) | undefined,
) {
  const origin = getApiPublicBaseUrl()
  const resource = `${origin}/mcp`
  const scopes = await scopesSupported(writeOn)
  return {
    resource,
    authorization_servers: [origin],
    scopes_supported: [scopes[1], scopes[0], ...scopes.slice(2)],
    bearer_methods_supported: ['header'],
    resource_documentation: resource,
    authorization_endpoint: `${origin}/auth/assistant/authorize`,
    request_host: req.header('host') ?? '',
  }
}

export async function assistantAuthorizationServerMetadata(
  writeOn: (() => Promise<boolean>) | undefined,
) {
  const origin = getApiPublicBaseUrl()
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/auth/assistant/authorize`,
    token_endpoint: `${origin}/assistant/oauth/token`,
    revocation_endpoint: `${origin}/assistant/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: await scopesSupported(writeOn),
  }
}
