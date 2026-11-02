import { DescribeDBClustersCommand, ModifyDBClusterCommand, RDSClient } from '@aws-sdk/client-rds'
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { mockClient } from 'aws-sdk-client-mock'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as log from '../log.js'
import {
  assertSecretAllowed,
  connectToDescribedEndpoint,
  connectWithRetry,
  fetchPepper,
  passwordIsLive,
  rotateMasterPassword,
  waitUntilPasswordApplied,
} from './clonePassword.js'

describe('clonePassword (QVR-19-AC47)', () => {
  const rds = mockClient(RDSClient)
  const secrets = mockClient(SecretsManagerClient)
  afterEach(() => {
    rds.reset()
    secrets.reset()
    vi.restoreAllMocks()
  })

  it('keeps polling while the pending password is set and stops once it is clear', async () => {
    expect(
      passwordIsLive({ Status: 'available', PendingModifiedValues: { MasterUserPassword: 'x' } }),
    ).toBe(false)
    expect(passwordIsLive({ Status: 'available' })).toBe(true)
    let polls = 0
    rds.on(DescribeDBClustersCommand).callsFake(() => {
      polls += 1
      const pending = polls < 3 ? { MasterUserPassword: 'pending' } : undefined
      return {
        DBClusters: [
          {
            Status: 'available',
            PendingModifiedValues: pending ? { MasterUserPassword: 'pending' } : {},
          },
        ],
      }
    })
    const sleeps: number[] = []
    await waitUntilPasswordApplied(
      new RDSClient({}),
      'quiver-sanitize-20261028-abcd1234',
      async (ms) => {
        sleeps.push(ms)
      },
    )
    expect(polls).toBe(3)
    expect(sleeps).toEqual([10_000, 10_000])
  })

  it('throws after 60 polls and does not log the password', async () => {
    rds.on(DescribeDBClustersCommand).resolves({
      DBClusters: [
        { Status: 'available', PendingModifiedValues: { MasterUserPassword: 'pending' } },
      ],
    })
    rds.on(ModifyDBClusterCommand).resolves({})
    const spy = vi.spyOn(log, 'logInfo')
    const sleeps: number[] = []
    await expect(
      rotateMasterPassword(new RDSClient({}), 'quiver-sanitize-20261028-abcd1234', async () => {
        sleeps.push(1)
      }),
    ).rejects.toThrow(/after 60 polls/)
    expect(sleeps).toHaveLength(59)
    const password =
      rds.commandCalls(ModifyDBClusterCommand)[0]?.args[0].input.MasterUserPassword ?? ''
    expect(password.length).toBeGreaterThan(0)
    expect(JSON.stringify(spy.mock.calls).includes(password)).toBe(false)
  })

  it('retries only errno 1045 and refuses a socket on the wrong host', async () => {
    let denied = 0
    const ok = await connectWithRetry(
      async () => {
        denied += 1
        if (denied < 4) throw Object.assign(new Error('denied'), { errno: 1045 })
        return { host: 'clone.example' }
      },
      async () => undefined,
    )
    expect(ok.host).toBe('clone.example')
    await expect(
      connectWithRetry(
        async () => {
          throw Object.assign(new Error('down'), { errno: 1044 })
        },
        async () => undefined,
      ),
    ).rejects.toThrow(/down/)
    let seventh = 0
    await expect(
      connectWithRetry(
        async () => {
          seventh += 1
          throw Object.assign(new Error('denied'), { errno: 1045 })
        },
        async () => undefined,
      ),
    ).rejects.toThrow(/denied/)
    expect(seventh).toBe(7)
    await expect(
      connectToDescribedEndpoint({
        endpoint: 'clone.example',
        password: 'secret-value',
        sleep: async () => undefined,
        connect: async () => ({ host: 'other.example' }),
      }),
    ).rejects.toThrow(/described endpoint/)
  })

  it('refuses prod and test secret names', async () => {
    expect(() => assertSecretAllowed('quiver-prod-pepper')).toThrow(/prod or test/)
    expect(() => assertSecretAllowed('quiver-test-pepper')).toThrow(/prod or test/)
    secrets.on(GetSecretValueCommand).resolves({})
    await expect(fetchPepper(new SecretsManagerClient({}), 'sanitize-pepper')).rejects.toThrow(
      /empty/,
    )
    secrets.reset()
    secrets.on(GetSecretValueCommand).resolves({ SecretString: 'pepper-fixture' })
    await expect(fetchPepper(new SecretsManagerClient({}), 'sanitize-pepper')).resolves.toBe(
      'pepper-fixture',
    )
  })
})
