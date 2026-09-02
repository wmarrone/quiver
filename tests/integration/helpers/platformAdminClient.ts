import request from 'supertest'
import { generateSlug } from '@quiver/types'
import { ApiClient } from '@quiver/api-client'
import type { Mock } from 'vitest'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { createIntegrationApp, type IntegrationAppResult } from './createIntegrationApp'
import { applyIntegrationAuthEnv } from './integrationEnv'
import { loginWithMockJwtCallback } from './sessionLogin'
import { createFetchForApp } from './supertestFetch'
import { seedAuthDomain, seedOrg, seedPlatformAdminGrants, seedUser } from '../seed'

export type PlatformAdminClientBundle = IntegrationAppResult & {
  client: ApiClient
  agent: ReturnType<typeof request.agent>
  platformEmail: string
}

/**
 * Real Express app + DB + mocked Cognito/Secrets, with a logged-in platform admin session on `client`.
 */
export async function createLoggedInPlatformAdminClient(
  exchangeAuthorizationCode: Mock<
    (code: string, redirectUri: string, cred: unknown) => Promise<unknown>
  >,
): Promise<PlatformAdminClientBundle> {
  applyIntegrationAuthEnv()
  const sys = await seedOrg(AppDataSource, { name: 'Platform (integration)', type: 0 })
  process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)

  const loginDomain = `${generateSlug()}.platform-int.test`
  const platformEmail = `plat-admin@${loginDomain}`
  await seedUser(AppDataSource, { orgId: sys.id, email: platformEmail, isAdmin: true })
  await seedPlatformAdminGrants(AppDataSource, sys.id, sys.type)
  await seedAuthDomain(AppDataSource, {
    orgId: sys.id,
    domain: loginDomain,
    providerType: 'cognito_native',
    syncStatus: 'active',
  })

  const integration = await createIntegrationApp(AppDataSource)
  const agent = request.agent(integration.app)
  await loginWithMockJwtCallback(agent, {
    app: integration.app,
    email: platformEmail,
    idTokenSigningKey: integration.idTokenSigningKey,
    exchangeAuthorizationCode,
  })

  const client = new ApiClient({
    baseUrl: 'http://integration.quiver.local',
    fetch: createFetchForApp(integration.app, agent),
  })

  return { ...integration, client, agent, platformEmail }
}
