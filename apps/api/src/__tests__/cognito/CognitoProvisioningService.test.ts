import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  CognitoIdentityProviderClient,
  CreateIdentityProviderCommand,
  DeleteIdentityProviderCommand,
  DescribeIdentityProviderCommand,
  DescribeUserPoolClientCommand,
  ListIdentityProvidersCommand,
  UpdateIdentityProviderCommand,
  UpdateUserPoolClientCommand,
} from '@aws-sdk/client-cognito-identity-provider'
import { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { mockClient } from 'aws-sdk-client-mock'
import { CognitoProvisioningService } from '../../services/cognito/CognitoProvisioningService'
import { CognitoSyncError } from '../../services/cognito/types'

const cognitoMock = mockClient(CognitoIdentityProviderClient)

/**
 * Kept only to prove a negative: after ADR-0005 the OIDC client secret arrives
 * on `AuthDomainCognitoInput`, so this service must never reach Secrets Manager.
 * Any call against this mock is a regression.
 */
const secretsAwsMock = mockClient(SecretsManagerClient)

let service: CognitoProvisioningService
const userPool = 'us-east-2_pool123'
const appClientId = 'app-client-test'
const clientSecret = 'oidc-client-secret-xyz'

beforeEach(() => {
  cognitoMock.reset()
  secretsAwsMock.reset()
  service = new CognitoProvisioningService(
    new CognitoIdentityProviderClient({ region: 'us-east-2' }),
    userPool,
    appClientId,
  )
})

afterEach(() => {
  expect(secretsAwsMock.calls()).toHaveLength(0)
})

describe('CognitoProvisioningService', () => {
  it('skips create for cognito_native', async () => {
    const r = await service.createIdentityProvider({
      slug: 'a1',
      domain: 'x.com',
      providerType: 'cognito_native',
      cognitoIdpName: null,
      oidcClientSecret: null,
      providerConfig: {},
    })
    expect(r).toEqual({ skipped: true, reason: 'cognito_native' })
  })

  it('createIdentityProvider (OIDC) sends expected command shape', async () => {
    cognitoMock
      .on(CreateIdentityProviderCommand)
      .resolves({ IdentityProvider: { ProviderName: 'idp-a1' } } as never)
    await service.createIdentityProvider({
      slug: 'a1',
      domain: 'x.com',
      providerType: 'oidc_generic',
      cognitoIdpName: null,
      oidcClientSecret: clientSecret,
      providerConfig: {
        client_id: 'cid',
        oidc_issuer: 'https://idp.example',
        authorize_scopes: 'openid',
      },
    })
    const calls = cognitoMock.commandCalls(CreateIdentityProviderCommand)
    expect(calls).toHaveLength(1)
    const input = (calls[0]!.args[0] as CreateIdentityProviderCommand).input
    expect(input?.ProviderType).toBe('OIDC')
    expect(input?.UserPoolId).toBe(userPool)
    expect(input?.ProviderName).toBe('x.com')
    expect(input?.ProviderDetails?.client_id).toBe('cid')
    expect(input?.ProviderDetails?.oidc_issuer).toBe('https://idp.example')
    expect(input?.ProviderDetails?.client_secret).toBe('oidc-client-secret-xyz')
  })

  it('createIdentityProvider derives a human-readable ProviderName from the domain', async () => {
    cognitoMock.on(CreateIdentityProviderCommand).resolves({ IdentityProvider: {} } as never)
    await service.createIdentityProvider({
      slug: 'w4rb9apfklbuzdn3',
      domain: 'dev.arwaud.com',
      providerType: 'oidc_generic',
      cognitoIdpName: null,
      oidcClientSecret: clientSecret,
      providerConfig: { client_id: 'cid', oidc_issuer: 'https://idp.example' },
    })
    const input = (
      cognitoMock.commandCalls(CreateIdentityProviderCommand)[0]!
        .args[0] as CreateIdentityProviderCommand
    ).input
    expect(input?.ProviderName).toBe('dev.arwaud.com')
  })

  it('createIdentityProvider preserves an already-provisioned cognitoIdpName', async () => {
    cognitoMock.on(CreateIdentityProviderCommand).resolves({ IdentityProvider: {} } as never)
    await service.createIdentityProvider({
      slug: 's1',
      domain: 'dev.arwaud.com',
      providerType: 'oidc_generic',
      cognitoIdpName: 'idp-legacy-name',
      oidcClientSecret: clientSecret,
      providerConfig: { client_id: 'cid', oidc_issuer: 'https://idp.example' },
    })
    const input = (
      cognitoMock.commandCalls(CreateIdentityProviderCommand)[0]!
        .args[0] as CreateIdentityProviderCommand
    ).input
    expect(input?.ProviderName).toBe('idp-legacy-name')
  })

  it('createIdentityProvider prefixes domains that start with a reserved provider keyword', async () => {
    cognitoMock.on(CreateIdentityProviderCommand).resolves({ IdentityProvider: {} } as never)
    await service.createIdentityProvider({
      slug: 'g1',
      domain: 'google-workspace-partner.com',
      providerType: 'oidc_generic',
      cognitoIdpName: null,
      oidcClientSecret: clientSecret,
      providerConfig: { client_id: 'cid', oidc_issuer: 'https://idp.example' },
    })
    const input = (
      cognitoMock.commandCalls(CreateIdentityProviderCommand)[0]!
        .args[0] as CreateIdentityProviderCommand
    ).input
    expect(input?.ProviderName).toBe('idp-google-workspace-partner.com')
  })

  it('createIdentityProvider caps ProviderName at 32 characters', async () => {
    cognitoMock.on(CreateIdentityProviderCommand).resolves({ IdentityProvider: {} } as never)
    await service.createIdentityProvider({
      slug: 'l1',
      domain: 'a-very-long-subdomain.customer-organization.example.com',
      providerType: 'oidc_generic',
      cognitoIdpName: null,
      oidcClientSecret: clientSecret,
      providerConfig: { client_id: 'cid', oidc_issuer: 'https://idp.example' },
    })
    const input = (
      cognitoMock.commandCalls(CreateIdentityProviderCommand)[0]!
        .args[0] as CreateIdentityProviderCommand
    ).input
    expect(input?.ProviderName?.length).toBe(32)
    expect(input?.ProviderName).toBe('a-very-long-subdomain.customer-o')
  })

  it('createIdentityProvider (SAML) includes MetadataURL', async () => {
    cognitoMock.on(CreateIdentityProviderCommand).resolves({ IdentityProvider: {} } as never)
    await service.createIdentityProvider({
      slug: 's1',
      domain: 's.com',
      providerType: 'saml_generic',
      cognitoIdpName: null,
      oidcClientSecret: null,
      providerConfig: { metadata_url: 'https://idp/m.xml' },
    })
    const calls = cognitoMock.commandCalls(CreateIdentityProviderCommand)
    const input = (calls[0]!.args[0] as CreateIdentityProviderCommand).input
    expect(input?.ProviderType).toBe('SAML')
    expect(input?.ProviderDetails?.MetadataURL).toBe('https://idp/m.xml')
  })

  it('update is idempotent (second call same shape)', async () => {
    cognitoMock.on(UpdateIdentityProviderCommand).resolves({} as never)
    const auth = {
      slug: 'a1',
      domain: 'x.com',
      providerType: 'oidc_generic' as const,
      cognitoIdpName: 'idp1',
      oidcClientSecret: clientSecret,
      providerConfig: { client_id: 'c', oidc_issuer: 'https://i' },
    } as const
    await service.updateIdentityProvider({ ...auth, providerType: 'oidc_generic' })
    await service.updateIdentityProvider({ ...auth, providerType: 'oidc_generic' })
    const calls = cognitoMock.commandCalls(UpdateIdentityProviderCommand)
    expect(calls).toHaveLength(2)
    const i0 = (calls[0]!.args[0] as UpdateIdentityProviderCommand).input
    const i1 = (calls[1]!.args[0] as UpdateIdentityProviderCommand).input
    expect(i0?.ProviderName).toBe('idp1')
    expect(i1?.ProviderName).toBe('idp1')
  })

  it('deleteIdentityProvider, describe, list', async () => {
    cognitoMock.on(DeleteIdentityProviderCommand).resolves({} as never)
    cognitoMock
      .on(DescribeIdentityProviderCommand)
      .resolves({ IdentityProvider: { ProviderName: 'p' } } as never)
    cognitoMock.on(ListIdentityProvidersCommand).resolves({ Providers: [] } as never)
    await service.deleteIdentityProvider('foo')
    const d = await service.describeIdentityProvider('foo')
    const l = await service.listIdentityProviders()
    const dels = cognitoMock.commandCalls(DeleteIdentityProviderCommand)
    expect((dels[0]!.args[0] as DeleteIdentityProviderCommand).input?.ProviderName).toBe('foo')
    expect(d.IdentityProvider?.ProviderName).toBe('p')
    expect(l.Providers ?? []).toEqual([])
  })

  it('listIdentityProviders follows NextToken until exhausted', async () => {
    cognitoMock
      .on(ListIdentityProvidersCommand)
      .resolvesOnce({
        Providers: [{ ProviderName: 'a', ProviderType: 'OIDC', ProviderDetails: {} }],
        NextToken: 'more',
      } as never)
      .resolvesOnce({
        Providers: [{ ProviderName: 'b', ProviderType: 'OIDC', ProviderDetails: {} }],
      } as never)
    const out = await service.listIdentityProviders()
    expect(out.Providers?.map((p) => p.ProviderName)).toEqual(['a', 'b'])
    expect(cognitoMock.commandCalls(ListIdentityProvidersCommand)).toHaveLength(2)
    const second = cognitoMock.commandCalls(ListIdentityProvidersCommand)[1]!
      .args[0] as ListIdentityProvidersCommand
    expect(second.input?.NextToken).toBe('more')
  })

  it('updateIdentityProvider wraps SDK errors in CognitoSyncError', async () => {
    cognitoMock.on(UpdateIdentityProviderCommand).rejects(new Error('simulated-update'))
    await expect(
      service.updateIdentityProvider({
        slug: 'a1',
        domain: 'x.com',
        providerType: 'oidc_generic',
        cognitoIdpName: 'idp1',
        oidcClientSecret: clientSecret,
        providerConfig: { client_id: 'c', oidc_issuer: 'https://i' },
      }),
    ).rejects.toMatchObject({ name: 'CognitoSyncError' })
  })

  it('propagates SDK errors as CognitoSyncError', async () => {
    cognitoMock.on(DeleteIdentityProviderCommand).rejects(new Error('simulated'))
    await expect(service.deleteIdentityProvider('x')).rejects.toMatchObject({
      name: 'CognitoSyncError',
    })
  })

  it('throws INVALID_PROVIDER for unknown type', async () => {
    await expect(
      service.createIdentityProvider({
        slug: 'q',
        domain: 'd.com',
        providerType: 'weird',
        cognitoIdpName: null,
        oidcClientSecret: null,
        providerConfig: {},
      }),
    ).rejects.toBeInstanceOf(CognitoSyncError)
  })

  it('attachIdpToAppClient appends provider and echoes describe fields on update', async () => {
    cognitoMock.on(DescribeUserPoolClientCommand).resolves({
      UserPoolClient: {
        ClientName: 'Test',
        SupportedIdentityProviders: ['COGNITO'],
        AllowedOAuthFlowsUserPoolClient: true,
        AllowedOAuthFlows: ['code'],
        AllowedOAuthScopes: ['openid', 'email', 'profile'],
        CallbackURLs: ['http://localhost:3000/auth/callback'],
      },
    } as never)
    cognitoMock.on(UpdateUserPoolClientCommand).resolves({} as never)
    const r = await service.attachIdpToAppClient('idp-new')
    expect(r).toEqual({ attached: true })
    const updCmd = cognitoMock.commandCalls(UpdateUserPoolClientCommand)[0]!
      .args[0] as UpdateUserPoolClientCommand
    const upd = updCmd.input
    expect(upd?.UserPoolId).toBe(userPool)
    expect(upd?.ClientId).toBe(appClientId)
    expect(upd?.SupportedIdentityProviders).toEqual(['COGNITO', 'idp-new'])
    expect(upd?.CallbackURLs).toEqual(['http://localhost:3000/auth/callback'])
  })

  it('attachIdpToAppClient updates the assistant client with its own callbacks and scope', async () => {
    const assistantId = 'assistant-client'
    const both = new CognitoProvisioningService(
      new CognitoIdentityProviderClient({ region: 'us-east-2' }),
      userPool,
      appClientId,
      assistantId,
    )
    cognitoMock
      .on(DescribeUserPoolClientCommand)
      .resolvesOnce({
        UserPoolClient: {
          ClientId: appClientId,
          ClientName: 'spa',
          SupportedIdentityProviders: ['COGNITO'],
          CallbackURLs: ['https://api.example/auth/callback'],
          AllowedOAuthScopes: ['openid', 'email', 'profile'],
          AllowedOAuthFlows: ['code'],
        },
      } as never)
      .resolvesOnce({
        UserPoolClient: {
          ClientId: assistantId,
          ClientName: 'assistant',
          SupportedIdentityProviders: ['COGNITO'],
          CallbackURLs: ['https://api.example/auth/assistant/callback'],
          AllowedOAuthScopes: ['openid', 'quiver/api.read'],
          AllowedOAuthFlows: ['code'],
          WriteAttributes: [],
        },
      } as never)
    cognitoMock.on(UpdateUserPoolClientCommand).resolves({} as never)
    const r = await both.attachIdpToAppClient('idp-new')
    expect(r).toEqual({ attached: true })
    const updates = cognitoMock.commandCalls(UpdateUserPoolClientCommand)
    expect(updates).toHaveLength(2)
    const spa = updates[0]!.args[0].input
    const assistant = updates[1]!.args[0].input
    expect(spa.ClientId).toBe(appClientId)
    expect(spa.AllowedOAuthScopes).toEqual(['openid', 'email', 'profile'])
    expect(spa.AllowedOAuthScopes).not.toContain('quiver/api.read')
    expect(assistant.ClientId).toBe(assistantId)
    expect(assistant.CallbackURLs).toEqual(['https://api.example/auth/assistant/callback'])
    expect(assistant.AllowedOAuthScopes).toEqual(['openid', 'quiver/api.read'])
    expect(assistant.WriteAttributes).toEqual([])
  })

  it('attachIdpToAppClient is no-op when provider already listed', async () => {
    cognitoMock.on(DescribeUserPoolClientCommand).resolves({
      UserPoolClient: {
        SupportedIdentityProviders: ['COGNITO', 'idp-x'],
      },
    } as never)
    const r = await service.attachIdpToAppClient('idp-x')
    expect(r).toEqual({ attached: false })
    expect(cognitoMock.commandCalls(UpdateUserPoolClientCommand)).toHaveLength(0)
  })

  it('detachIdpFromAppClient removes provider when present', async () => {
    cognitoMock.on(DescribeUserPoolClientCommand).resolves({
      UserPoolClient: {
        SupportedIdentityProviders: ['COGNITO', 'idp-x'],
        AllowedOAuthFlowsUserPoolClient: true,
      },
    } as never)
    cognitoMock.on(UpdateUserPoolClientCommand).resolves({} as never)
    const r = await service.detachIdpFromAppClient('idp-x')
    expect(r).toEqual({ detached: true })
    const updCmd = cognitoMock.commandCalls(UpdateUserPoolClientCommand)[0]!
      .args[0] as UpdateUserPoolClientCommand
    expect(updCmd.input?.SupportedIdentityProviders).toEqual(['COGNITO'])
  })

  it('detachIdpFromAppClient is no-op when provider absent', async () => {
    cognitoMock.on(DescribeUserPoolClientCommand).resolves({
      UserPoolClient: { SupportedIdentityProviders: ['COGNITO'] },
    } as never)
    const r = await service.detachIdpFromAppClient('idp-missing')
    expect(r).toEqual({ detached: false })
    expect(cognitoMock.commandCalls(UpdateUserPoolClientCommand)).toHaveLength(0)
  })

  it('attachIdpToAppClient wraps Describe failures in CognitoSyncError', async () => {
    cognitoMock.on(DescribeUserPoolClientCommand).rejects(new Error('no-describe'))
    await expect(service.attachIdpToAppClient('idp-x')).rejects.toMatchObject({
      name: 'CognitoSyncError',
    })
  })
})
